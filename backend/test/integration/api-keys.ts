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

import { createPrivateKey, createPublicKey } from 'crypto';
import fs from 'fs';
import { expect } from 'chai';
import sinon from 'sinon';
import createApp, { Application } from '../../src';
import TokenHandler from '../../src/authentication/token-handler';
import Config from '../../src/config';
import { ApiKeyResponse, ApiKeyWithSecretResponse } from '../../src/controller/response/api-key-response';
import { TransactionResponse } from '../../src/controller/response/transaction-response';
import ApiKey from '../../src/entity/api-key';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import AssignedRole from '../../src/entity/rbac/assigned-role';
import Permission from '../../src/entity/rbac/permission';
import Role from '../../src/entity/rbac/role';
import Transaction from '../../src/entity/transactions/transaction';
import InvoiceUser from '../../src/entity/user/invoice-user';
import User, { TermsOfServiceStatus, UserType } from '../../src/entity/user/user';
import { toDutchDay } from '../../src/helpers/timestamps';
import { API_KEY_SCOPES, ApiKeyScope } from '../../src/rbac/api-key-scopes';
import RoleManager from '../../src/rbac/role-manager';
import ServerSettingsStore from '../../src/server-settings/server-settings-store';
import BalanceService from '../../src/service/balance-service';
import RBACService from '../../src/service/rbac-service';
import TransferService from '../../src/service/transfer-service';
import UserDataExportService from '../../src/service/user-data-export-service';
import UserService from '../../src/service/user-service';
import { request } from '../helpers/request';
import generateBalance, { finishTestDB } from '../helpers/test-helpers';
import { ensureProductionRoles } from '../helpers/user-factory';
import {
  ContainerSeeder, PointOfSaleSeeder, ProductCategorySeeder, ProductSeeder, RbacSeeder, TransactionSeeder, VatGroupSeeder,
} from '../seed';

const DAY_MS = 24 * 60 * 60 * 1000;
const day = (offset: number) => toDutchDay(new Date(Date.now() + offset * DAY_MS));
const euros = (amount: number) => ({ amount: amount * 100, currency: 'EUR' as const, precision: 2 });
const scope = (action: string, entity: string, attributes = ['*']): ApiKeyScope => ({ entity, action, attributes });
const READ_USERS = scope('get', 'User', ['id', 'firstName', 'lastName']);
const EVERY_SCOPE = API_KEY_SCOPES.map(({ entity, action, attributes, optionalAttributes }) => (
  scope(action, entity, [...attributes, ...optionalAttributes])
));

describe('API keys', () => {
  let app: Application;
  let tokenHandler: TokenHandler;
  let admin: User;
  let adminToken: string;
  let member: User;
  let organ: User;

  type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
  const call = async (bearer: string, method: Method, path: string, body?: object) => {
    const req = request(app.app)[method](`/v1${path}`).set('Authorization', `Bearer ${bearer}`);
    return body ? req.send(body) : req;
  };

  const saveUser = (fields: Partial<User>) => User.save(Object.assign(new User(), {
    active: true, tosRequired: false, ...fields,
  }));
  const tokenFor = async (user: User) => tokenHandler.signToken({
    user,
    roles: (await new RoleManager().getRoles(user)).map((r) => r.name),
    organs: [],
    acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
  }, 'nonce');

  let keyCount = 0;
  const createKey = async (scopes: ApiKeyScope[], fields: object = {}): Promise<ApiKeyWithSecretResponse> => {
    keyCount += 1;
    const res = await call(adminToken, 'post', '/api-keys', {
      name: `Key ${keyCount}`, expiresOn: null, scopes, ...fields,
    });
    expect(res.status, JSON.stringify(res.body)).to.equal(201);
    return res.body;
  };
  const listKey = async (id: number): Promise<ApiKeyResponse | undefined> => {
    const res = await call(adminToken, 'get', '/api-keys');
    expect(res.status).to.equal(200);
    return (res.body as ApiKeyResponse[]).find((key) => key.id === id);
  };
  const auditOf = (id: number) => AuditLogEntry.find({
    where: { entityType: AuditEntityType.API_KEY, entityId: String(id) }, order: { id: 'ASC' },
  });
  const expire = (id: number) => ApiKey.update({ id }, { expiresOn: day(-1) });

  beforeAll(async () => {
    vi.stubEnv('ENABLE_LDAP', undefined);
    vi.stubEnv('STRIPE_PUBLIC_KEY', 'pk_test');
    vi.stubEnv('STRIPE_PRIVATE_KEY', 'sk_test');
    vi.stubEnv('STRIPE_RETURN_URL', 'http://localhost');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
    app = await createApp();
    // Nothing here waits for a mail, and the runner would keep changing tasks in the background.
    await app.taskRunner.close();

    const privateKey = createPrivateKey(fs.readFileSync(Config.get().auth.jwtKeyPath));
    tokenHandler = new TokenHandler({
      algorithm: 'RS512',
      privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      publicKey: createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }),
      expiry: 3600,
    });

    await ensureProductionRoles();
    admin = await saveUser({ firstName: 'Sam', lastName: 'Admin', type: UserType.LOCAL_ADMIN, email: 'sam@example.com' });
    member = await saveUser({ firstName: 'Anna', lastName: 'Member', type: UserType.MEMBER, email: 'anna@example.com' });
    organ = await saveUser({ firstName: 'ABC', type: UserType.ORGAN });
    adminToken = await tokenFor(admin);
  });

  afterEach(() => sinon.restore());

  afterAll(async () => {
    await finishTestDB(app.connection);
    // The database is closed already, so stop only what `Application.stop` stops besides it.
    app.server.close();
    await app.webSocketService.close();
    await app.redisConnection?.quit();
    // Test files share a process, and the Stripe tests call Stripe when these are set.
    vi.unstubAllEnvs();
  });

  describe('managing keys', () => {
    it('should show the secret once and store only its hash', async () => {
      const created = await createKey([scope('get', 'Invoice')], { name: 'Narrowcasting', expiresOn: day(10) });
      expect(app.specification.validateModel('ApiKeyWithSecretResponse', created, false, true).valid).to.equal(true);
      expect(created.secret).to.match(/^sudosos_[\w-]{43}$/);
      expect(created.secret.startsWith(created.prefix)).to.equal(true);

      const listed = await listKey(created.id);
      expect(app.specification.validateModel('ApiKeyResponse', listed, false, true).valid).to.equal(true);
      const { secret, ...withoutSecret } = created;
      expect(listed).to.deep.equal(withoutSecret);
      expect(listed).to.deep.include({
        name: 'Narrowcasting', expiresOn: day(10), expired: false, lastUsedAt: null, revision: 1, scopes: [scope('get', 'Invoice')],
      });
      expect(listed.createdBy.id).to.equal(admin.id);

      const stored = await ApiKey.findOneByOrFail({ id: created.id });
      expect(JSON.stringify(stored)).to.not.include(secret);
      expect(JSON.stringify(listed)).to.not.include(stored.secretHash);
      const [entry] = await auditOf(created.id);
      expect(entry.action).to.equal(AuditAction.API_KEY_CREATE);
      expect(entry.actor.id).to.equal(admin.id);
      expect(JSON.stringify(entry)).to.not.include(secret).and.not.include(stored.secretHash);
    });

    it('should return the scopes a key may have', async () => {
      const res = await call(adminToken, 'get', '/api-keys/scopes');
      expect(res.status).to.equal(200);
      expect(res.body).to.have.lengthOf(API_KEY_SCOPES.length);
      res.body.forEach((option: object) => {
        expect(app.specification.validateModel('ApiKeyScopeOptionResponse', option, false, true).valid).to.equal(true);
      });
    });

    ([
      ['a blank name', { name: '  ' }, 400, 'INVALID_API_KEY_NAME'],
      ['a long name', { name: 'a'.repeat(65) }, 400, 'INVALID_API_KEY_NAME'],
      ['an expiry date in the past', { expiresOn: day(-1) }, 400, 'INVALID_EXPIRY'],
      ['a day that does not exist', { expiresOn: '2999-02-30' }, 400, 'INVALID_EXPIRY'],
      ['a time as expiry date', { expiresOn: '2999-01-01T00:00:00Z' }, 400, 'INVALID_EXPIRY'],
      ['no scopes', { scopes: [] }, 400, 'SCOPE_NOT_ALLOWED'],
      ['a scope that gives access', { scopes: [scope('create', 'User')] }, 400, 'SCOPE_NOT_ALLOWED'],
      ['an unknown scope', { scopes: [scope('eat', 'Banner')] }, 400, 'SCOPE_NOT_ALLOWED'],
      ['the same scope twice', { scopes: [scope('get', 'Banner'), scope('get', 'Banner')] }, 400, 'SCOPE_NOT_ALLOWED'],
      ['every field of users', { scopes: [scope('get', 'User')] }, 400, 'SCOPE_NOT_ALLOWED'],
      ['users without a name', { scopes: [scope('get', 'User', ['id'])] }, 400, 'SCOPE_NOT_ALLOWED'],
    ] as [string, object, number, string][]).forEach(([title, fields, status, code]) => {
      it(`should refuse ${title}`, async () => {
        const res = await call(adminToken, 'post', '/api-keys', {
          name: 'Refused', expiresOn: null, scopes: [scope('get', 'Banner')], ...fields,
        });
        expect(res.status).to.equal(status);
        expect(res.body.code).to.equal(code);
        expect(await User.countBy({ firstName: 'Refused' })).to.equal(0);
      });
    });

    it('should refuse a body with the wrong types', async () => {
      for (const fields of [{ scopes: undefined }, { scopes: 'all' }, { name: 5 }, { scopes: [{ entity: 'Banner' }] }]) {
        const res = await call(adminToken, 'post', '/api-keys', { name: 'Refused', scopes: [scope('get', 'Banner')], ...fields });
        expect(res.status, JSON.stringify(fields)).to.equal(400);
      }
    });

    it('should accept a key that works until the end of today', async () => {
      const { secret } = await createKey([scope('get', 'Banner')], { expiresOn: day(0) });
      expect((await call(secret, 'get', '/banners')).status).to.equal(200);
    });

    it('should keep names unique until a key is revoked', async () => {
      const first = await createKey([scope('get', 'Banner')], { name: 'Unique' });
      const other = await createKey([scope('get', 'Banner')]);

      const create = await call(adminToken, 'post', '/api-keys', { name: ' unique ', scopes: [scope('get', 'Banner')] });
      expect([create.status, create.body.code]).to.deep.equal([409, 'DUPLICATE_API_KEY_NAME']);
      const rename = await call(adminToken, 'patch', `/api-keys/${other.id}`, { revision: 1, name: 'UNIQUE' });
      expect([rename.status, rename.body.code]).to.deep.equal([409, 'DUPLICATE_API_KEY_NAME']);
      const sameName = await call(adminToken, 'patch', `/api-keys/${first.id}`, { revision: 1, name: 'UNIQUE' });
      expect(sameName.status).to.equal(200);

      expect((await call(adminToken, 'delete', `/api-keys/${first.id}`)).status).to.equal(204);
      await createKey([scope('get', 'Banner')], { name: 'Unique' });
    });

    it('should give one of two keys created at once the name', async () => {
      const body = { name: 'Race', scopes: [scope('get', 'Banner')] };
      const results = await Promise.all([1, 2].map(() => call(adminToken, 'post', '/api-keys', body)));
      expect(results.map((r) => r.status)).to.have.members([201, 409]);
    });

    it('should apply changed scopes to the next request', async () => {
      const { id, secret } = await createKey([scope('get', 'Invoice')]);
      expect((await call(secret, 'get', '/invoices')).status).to.equal(200);
      expect((await call(secret, 'get', '/transfers')).status).to.equal(403);

      const res = await call(adminToken, 'patch', `/api-keys/${id}`, {
        revision: 1, name: 'Reporting', expiresOn: day(5), scopes: [scope('get', 'Transfer')],
      });
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.include({
        name: 'Reporting', expiresOn: day(5), revision: 2, scopes: [scope('get', 'Transfer')],
      });
      expect(res.body).to.not.have.property('secret');
      expect((await call(secret, 'get', '/invoices')).status).to.equal(403);
      expect((await call(secret, 'get', '/transfers')).status).to.equal(200);

      const [, entry] = await auditOf(id);
      expect(entry.action).to.equal(AuditAction.API_KEY_UPDATE);
      expect(entry.changes.scopes).to.deep.equal({ before: [scope('get', 'Invoice')], after: [scope('get', 'Transfer')] });

      const noExpiry = await call(adminToken, 'patch', `/api-keys/${id}`, { revision: 2, expiresOn: null });
      expect(noExpiry.body).to.deep.include({ name: 'Reporting', expiresOn: null, scopes: [scope('get', 'Transfer')] });
    });

    it('should refuse a change based on an old revision, but not because the key was used', async () => {
      const { id, secret } = await createKey([scope('get', 'Invoice')]);
      expect((await call(secret, 'get', '/invoices')).status).to.equal(200);
      expect((await call(adminToken, 'patch', `/api-keys/${id}`, { revision: 1, name: 'Changed' })).status).to.equal(200);

      const patch = await call(adminToken, 'patch', `/api-keys/${id}`, { revision: 1, scopes: [scope('get', 'Balance')] });
      expect([patch.status, patch.body.code]).to.deep.equal([409, 'API_KEY_CHANGED']);
      const roll = await call(adminToken, 'post', `/api-keys/${id}/roll`, { revision: 1, expiresOn: null });
      expect([roll.status, roll.body.code]).to.deep.equal([409, 'API_KEY_CHANGED']);
      expect((await listKey(id)).scopes).to.deep.equal([scope('get', 'Invoice')]);
      expect((await call(secret, 'get', '/invoices')).status).to.equal(200);
    });

    it('should let one of two rolls at once win', async () => {
      const { id } = await createKey([scope('get', 'Banner')]);
      const results = await Promise.all([1, 2].map(() => call(adminToken, 'post', `/api-keys/${id}/roll`, { revision: 1, expiresOn: null })));
      expect(results.map((r) => r.status)).to.have.members([200, 409]);
      const winner = results.find((r) => r.status === 200).body as ApiKeyWithSecretResponse;
      expect((await call(winner.secret, 'get', '/banners')).status).to.equal(200);
    });

    it('should replace the secret when a key is rolled', async () => {
      const old = await createKey([scope('get', 'Banner')]);
      expect((await call(old.secret, 'get', '/banners')).status).to.equal(200);
      expect((await listKey(old.id)).lastUsedAt).to.be.a('string');

      const res = await call(adminToken, 'post', `/api-keys/${old.id}/roll`, { revision: 1, expiresOn: day(30) });
      expect(res.status).to.equal(200);
      const rolled = res.body as ApiKeyWithSecretResponse;
      expect(rolled).to.deep.include({
        id: old.id, name: old.name, createdAt: old.createdAt, expiresOn: day(30), lastUsedAt: null, revision: 2, scopes: old.scopes,
      });
      expect(rolled.secret).to.not.equal(old.secret);

      const refused = await call(old.secret, 'get', '/banners');
      expect([refused.status, refused.body.code]).to.deep.equal([401, 'INVALID_TOKEN']);
      expect((await listKey(old.id)).lastUsedAt).to.equal(null);
      expect((await call(rolled.secret, 'get', '/banners')).status).to.equal(200);
      expect((await call(rolled.secret, 'get', '/invoices')).status).to.equal(403);

      const [, entry] = await auditOf(old.id);
      expect(entry.action).to.equal(AuditAction.API_KEY_ROLL);
      expect(JSON.stringify(entry)).to.not.include(rolled.secret);
    });

    it('should refuse an expired key until it is rolled', async () => {
      const { id, secret } = await createKey([scope('get', 'Banner')]);
      await expire(id);

      const refused = await call(secret, 'get', '/banners');
      expect([refused.status, refused.body.code]).to.deep.equal([401, 'API_KEY_EXPIRED']);
      expect(await listKey(id)).to.deep.include({ expired: true, lastUsedAt: null });
      const patch = await call(adminToken, 'patch', `/api-keys/${id}`, { revision: 1, expiresOn: null });
      expect([patch.status, patch.body.code]).to.deep.equal([409, 'API_KEY_EXPIRED']);
      const sameDate = await call(adminToken, 'post', `/api-keys/${id}/roll`, { revision: 1 });
      expect([sameDate.status, sameDate.body.code]).to.deep.equal([400, 'INVALID_EXPIRY']);

      const rolled = await call(adminToken, 'post', `/api-keys/${id}/roll`, { revision: 1, expiresOn: null });
      expect(rolled.status).to.equal(200);
      expect(rolled.body.expired).to.equal(false);
      expect((await call(secret, 'get', '/banners')).body.code).to.equal('INVALID_TOKEN');
      expect((await call(rolled.body.secret, 'get', '/banners')).status).to.equal(200);
    });

    it('should stop a revoked key at once and keep its account closed', async () => {
      const { id, secret, name } = await createKey([scope('get', 'Banner')]);
      const { roleId } = await ApiKey.findOneByOrFail({ id });
      expect((await call(secret, 'get', '/banners')).status).to.equal(200);

      expect((await call(adminToken, 'delete', `/api-keys/${id}`)).status).to.equal(204);
      const refused = await call(secret, 'get', '/banners');
      expect([refused.status, refused.body.code]).to.deep.equal([401, 'INVALID_TOKEN']);
      expect(await listKey(id)).to.equal(undefined);
      expect(await Role.countBy({ id: roleId })).to.equal(0);
      expect(await Permission.countBy({ roleId })).to.equal(0);
      expect(await User.findOneBy({ id })).to.deep.include({ firstName: name, deleted: true, active: false });
      expect((await auditOf(id)).map((e) => e.action)).to.deep.equal([AuditAction.API_KEY_CREATE, AuditAction.API_KEY_DELETE]);

      for (const [method, path, body] of [
        ['delete', `/api-keys/${id}`], ['patch', `/api-keys/${id}`, { revision: 1 }], ['post', `/api-keys/${id}/roll`, { revision: 1 }],
      ] as [Method, string, object?][]) {
        const res = await call(adminToken, method, path, body);
        expect([res.status, res.body.code]).to.deep.equal([404, 'API_KEY_NOT_FOUND']);
      }
    });
  });

  describe('limits of the person managing keys', () => {
    let limited: string;

    beforeAll(async () => {
      const [role] = await new RbacSeeder().seed([{
        name: 'Integration manager',
        permissions: {
          ApiKey: Object.fromEntries(['create', 'get', 'update', 'delete'].map((a) => [a, { all: new Set(['*']) }])),
          Invoice: { get: { all: new Set(['*']) } },
          User: { get: { all: new Set(['id', 'firstName', 'lastName']) } },
        },
        assignmentCheck: async () => false,
      }]);
      const bea = await saveUser({ firstName: 'Bea', type: UserType.MEMBER });
      await AssignedRole.save({ userId: bea.id, roleId: role.role.id } as AssignedRole);
      limited = await tokenFor(bea);
    });

    it('should not let them give a key more than they have', async () => {
      const create = (scopes: ApiKeyScope[]) => call(limited, 'post', '/api-keys', { name: `Bea ${JSON.stringify(scopes).length}`, scopes });
      expect((await create([scope('get', 'Invoice'), READ_USERS])).status).to.equal(201);
      for (const scopes of [
        [scope('get', 'Transfer')], [scope('get', 'User', ['id', 'firstName', 'lastName', 'email'])],
      ]) {
        const res = await create(scopes);
        expect([res.status, res.body.code]).to.deep.equal([403, 'SCOPE_ESCALATION']);
      }
    });

    it('should let them remove a scope they lack, but not add it or see the secret', async () => {
      const { id, secret } = await createKey([scope('get', 'Invoice'), scope('get', 'Transfer'), READ_USERS]);

      const roll = await call(limited, 'post', `/api-keys/${id}/roll`, { revision: 1 });
      expect([roll.status, roll.body.code]).to.deep.equal([403, 'SCOPE_ESCALATION']);
      expect((await call(secret, 'get', '/transfers')).status).to.equal(200);

      const renamed = await call(limited, 'patch', `/api-keys/${id}`, {
        revision: 1, name: 'Finance export', scopes: [scope('get', 'Transfer'), scope('get', 'Invoice'), READ_USERS],
      });
      expect(renamed.status).to.equal(200);
      const removed = await call(limited, 'patch', `/api-keys/${id}`, { revision: 2, scopes: [scope('get', 'Invoice'), READ_USERS] });
      expect(removed.status).to.equal(200);

      for (const scopes of [
        [scope('get', 'Invoice'), READ_USERS, scope('get', 'Transfer')],
        [scope('get', 'Invoice'), scope('get', 'User', ['id', 'firstName', 'lastName', 'email'])],
      ]) {
        const added = await call(limited, 'patch', `/api-keys/${id}`, { revision: 3, scopes });
        expect([added.status, added.body.code]).to.deep.equal([403, 'SCOPE_ESCALATION']);
      }
      expect((await listKey(id)).scopes).to.deep.equal([scope('get', 'Invoice'), READ_USERS]);
      expect((await call(limited, 'post', `/api-keys/${id}/roll`, { revision: 3 })).status).to.equal(200);
    });

    it('should refuse someone without the permission', async () => {
      const token = await tokenFor(member);
      const { id } = await createKey([scope('get', 'Banner')]);
      for (const [method, path, body] of [
        ['get', '/api-keys'], ['get', '/api-keys/scopes'], ['post', '/api-keys', { name: 'No', scopes: [READ_USERS] }],
        ['patch', `/api-keys/${id}`, { revision: 1 }], ['post', `/api-keys/${id}/roll`, { revision: 1 }], ['delete', `/api-keys/${id}`],
      ] as [Method, string, object?][]) {
        expect((await call(token, method, path, body)).status, `${method} ${path}`).to.equal(403);
      }
    });

    it('should not change a key when its creator loses their role and closes', async () => {
      const role = await Role.findOneByOrFail({ name: 'Integration manager' });
      const creator = await saveUser({ firstName: 'Creator', type: UserType.MEMBER });
      await AssignedRole.save({ userId: creator.id, roleId: role.id } as AssignedRole);
      const { body } = await call(await tokenFor(creator), 'post', '/api-keys', { name: 'Outlives', scopes: [scope('get', 'Invoice')] });

      await AssignedRole.delete({ userId: creator.id });
      await User.update(creator.id, { deleted: true, active: false });
      expect((await call(body.secret, 'get', '/invoices')).status).to.equal(200);
      expect((await listKey(body.id)).createdBy).to.deep.include({ id: creator.id, firstName: 'Creator' });
    });
  });

  describe('requests with a key', () => {
    it('should answer without a refreshed token and hide emails the key may not see', async () => {
      const without = await createKey([READ_USERS]);
      const res = await call(without.secret, 'get', '/users');
      expect(res.status).to.equal(200);
      expect(res.headers).to.not.have.property('set-authorization');
      expect(res.body.records).to.not.be.empty;
      res.body.records.forEach((u: object) => expect(u).to.not.have.property('email'));

      const withEmail = await createKey([scope('get', 'User', ['email', 'lastName', 'firstName', 'id'])]);
      const emails = (await call(withEmail.secret, 'get', '/users')).body.records.map((u: { email: string }) => u.email);
      expect(emails).to.include('anna@example.com');
      expect((await call(withEmail.secret, 'get', `/users/${member.id}/settings`)).status).to.equal(403);
    });

    it('should record the last use at most once a minute', async () => {
      const { id, secret } = await createKey([scope('get', 'Banner')]);
      await call(secret, 'get', '/banners');
      const recent = new Date(Date.now() - 30 * 1000);
      recent.setMilliseconds(0);
      await ApiKey.update({ id }, { lastUsedAt: recent });
      await call(secret, 'get', '/banners');
      expect((await listKey(id)).lastUsedAt).to.equal(recent.toISOString());

      await ApiKey.update({ id }, { lastUsedAt: new Date(Date.now() - 2 * 60 * 1000) });
      await call(secret, 'get', '/banners');
      expect(Date.now() - new Date((await listKey(id)).lastUsedAt).getTime()).to.be.lessThan(30 * 1000);
    });

    it('should refuse an unknown secret and never take one for the other', async () => {
      for (const bearer of ['sudosos_', `sudosos_${'a'.repeat(43)}`, `sudosos_${adminToken}`]) {
        const res = await call(bearer, 'get', '/banners');
        expect([res.status, res.body.code]).to.deep.equal([401, 'INVALID_TOKEN']);
      }
    });

    it('should never reach what hands out tokens, keys or access', async () => {
      const { id, secret } = await createKey(EVERY_SCOPE);
      const forbidden: [Method, string, object?][] = [
        ['get', '/authentication/refresh-token'],
        ['get', '/Authentication/Refresh-Token'],
        ['post', '/authentication/qr/generate'],
        ['post', '/authentication/till-pairing/confirm', { code: 'ABCDEF', pointOfSaleId: 1 }],
        ['get', '/api-keys'],
        ['get', '/API-keys/scopes'],
        ['post', '/api-keys', { name: 'Child', scopes: [READ_USERS] }],
        ['patch', `/api-keys/${id}`, { revision: 1, expiresOn: null }],
        ['post', `/api-keys/${id}/roll`, { revision: 1 }],
      ];
      for (const [method, path, body] of forbidden) {
        const res = await call(secret, method, path, body);
        expect([path, res.status, res.body.code]).to.deep.equal([path, 403, 'API_KEY_FORBIDDEN']);
      }

      const denied: [Method, string, object?][] = [
        ['post', '/users', { firstName: 'New', email: 'new@example.com', type: UserType.LOCAL_ADMIN, canGoIntoDebt: false, ofAge: true }],
        ['patch', `/users/${member.id}`, { firstName: 'Changed' }],
        ['delete', `/users/${member.id}`],
        ['post', `/users/${member.id}/reopen`],
        ['put', `/users/${member.id}/authenticators/pin`, { pin: '1234' }],
        ['post', `/users/${admin.id}/authenticators/key`],
        ['post', '/rbac/roles', { name: 'Mine' }],
        ['post', '/users/accept-tos', { extensiveDataProcessing: false, version: '1' }],
      ];
      for (const [method, path, body] of denied) {
        const res = await call(secret, method, path, body);
        expect([path, res.status, res.body.code]).to.deep.equal([path, 403, 'INSUFFICIENT_PERMISSIONS']);
      }
    });

    it('should follow maintenance mode, unless a scope overrides it', async () => {
      const { secret } = await createKey([scope('get', 'Banner')]);
      const override = await createKey([scope('get', 'Banner'), scope('override', 'Maintenance')]);
      const operator = await createKey([scope('update', 'Maintenance')]);

      expect((await call(operator.secret, 'put', '/server-settings/maintenance-mode', { enabled: true })).status).to.equal(204);
      try {
        expect((await call(secret, 'get', '/banners')).status).to.equal(503);
        expect((await call(override.secret, 'get', '/banners')).status).to.equal(200);
      } finally {
        expect((await call(operator.secret, 'put', '/server-settings/maintenance-mode', { enabled: false })).status).to.equal(204);
      }
      expect((await call(secret, 'get', '/banners')).status).to.equal(200);
    });

    it('should pass on an unexpected error instead of hanging', async () => {
      sinon.stub(ApiKey.getRepository().manager, 'findOne').rejects(new Error('Database down'));
      expect((await call('sudosos_anything', 'get', '/banners')).status).to.equal(500);
    });
  });

  describe('the integration account', () => {
    let key: ApiKeyWithSecretResponse;
    let role: Role;

    beforeAll(async () => {
      key = await createKey([scope('get', 'Banner')], { name: 'Webshop' });
      const { roleId } = await ApiKey.findOneByOrFail({ id: key.id });
      role = await Role.findOneByOrFail({ id: roleId });
    });

    it('should be found as an integration', async () => {
      for (const path of ['/users?take=500', '/users?type=INTEGRATION', '/users?search=Webshop', `/users?id=${key.id}`]) {
        const res = await call(adminToken, 'get', path);
        expect(res.status, path).to.equal(200);
        expect(res.body.records.map((u: User) => u.id), path).to.include(key.id);
      }
      const res = await call(adminToken, 'get', `/users/${key.id}`);
      expect(res.body).to.deep.include({ firstName: 'Webshop', type: UserType.INTEGRATION, active: true });
    });

    it('should only change its name through the key', async () => {
      const { id } = await createKey([scope('get', 'Banner')], { name: 'Narrowcast' });
      for (const fields of [{ firstName: 'Other' }, { lastName: 'Other' }, { nickname: 'Other' }]) {
        const res = await call(adminToken, 'patch', `/users/${id}`, fields);
        expect([res.status, res.body.code], JSON.stringify(fields)).to.deep.equal([409, 'API_KEY_ACCOUNT_NAME']);
      }
      expect((await call(adminToken, 'patch', `/users/${id}`, { firstName: 'Narrowcast', nickname: '', ofAge: true })).status).to.equal(200);

      expect((await call(adminToken, 'patch', `/api-keys/${id}`, { revision: 1, name: 'Screens' })).status).to.equal(200);
      expect((await call(adminToken, 'get', `/users/${id}`)).body.firstName).to.equal('Screens');
    });

    it('should stop the key while it is inactive', async () => {
      const { id, secret } = await createKey([scope('get', 'Banner')]);
      expect((await call(adminToken, 'patch', `/users/${id}`, { active: false })).status).to.equal(200);
      const refused = await call(secret, 'get', '/banners');
      expect([refused.status, refused.body.code]).to.deep.equal([401, 'INVALID_TOKEN']);
      expect((await listKey(id)).active).to.equal(false);

      expect((await call(adminToken, 'patch', `/users/${id}`, { active: true })).status).to.equal(200);
      expect((await call(secret, 'get', '/banners')).status).to.equal(200);
    });

    it('should revoke the key when it closes, also after it is reopened', async () => {
      const { id, secret } = await createKey([scope('get', 'Banner')]);
      const { roleId } = await ApiKey.findOneByOrFail({ id });
      expect((await call(adminToken, 'delete', `/users/${id}`)).status).to.equal(204);
      expect((await call(secret, 'get', '/banners')).status).to.equal(401);
      expect(await listKey(id)).to.equal(undefined);
      expect(await Role.countBy({ id: roleId })).to.equal(0);
      expect((await auditOf(id)).map((e) => e.action)).to.deep.equal([AuditAction.API_KEY_CREATE, AuditAction.API_KEY_DELETE]);

      expect((await call(adminToken, 'post', `/users/${id}/reopen`)).status).to.equal(200);
      expect((await call(adminToken, 'patch', `/users/${id}`, { active: true })).status).to.equal(200);
      expect((await call(secret, 'get', '/banners')).status).to.equal(401);
    });

    it('should not leave a working key when it is changed while its account closes', async () => {
      const { id, secret } = await createKey([scope('get', 'Banner')]);
      const { roleId } = await ApiKey.findOneByOrFail({ id });
      const [closed, rolled, renamed] = await Promise.all([
        call(adminToken, 'delete', `/users/${id}`),
        call(adminToken, 'post', `/api-keys/${id}/roll`, { revision: 1 }),
        call(adminToken, 'patch', `/api-keys/${id}`, { revision: 1, name: 'Renamed too late' }),
      ]);
      expect(closed.status).to.equal(204);
      expect(rolled.status).to.be.oneOf([200, 404, 409]);
      expect(renamed.status).to.be.oneOf([200, 404, 409]);

      for (const bearer of [secret, rolled.body.secret].filter(Boolean)) {
        expect((await call(bearer, 'get', '/banners')).status).to.equal(401);
      }
      expect(await ApiKey.countBy({ id })).to.equal(0);
      expect(await Role.countBy({ id: roleId })).to.equal(0);
      expect(await User.findOneBy({ id })).to.deep.include({ deleted: true, active: false });
    });

    it('should not give the key the permissions of its roles', async () => {
      const { id, secret } = await createKey([scope('get', 'Banner')]);
      const superAdmin = await Role.findOneByOrFail({ name: 'Super admin' });
      await AssignedRole.save({ userId: id, roleId: superAdmin.id } as AssignedRole);
      expect((await call(secret, 'get', '/invoices')).status).to.equal(403);
    });

    it('should let an integration that signed in use the endpoints that refuse keys', async () => {
      const integration = await saveUser({ firstName: 'From AD', type: UserType.INTEGRATION });
      expect((await call(await tokenFor(integration), 'get', '/authentication/refresh-token')).status).to.equal(200);
    });

    it('should not take part in money', async () => {
      const transfer = await call(adminToken, 'post', '/transfers', { amount: euros(5), description: 'To a key', toId: key.id });
      expect(transfer.status).to.equal(400);
      const payment = await call(adminToken, 'post', '/payment-requests', {
        forId: key.id, amount: euros(5), expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
      });
      expect(payment.status).to.equal(400);
    });

    it('should keep its private role out of role management', async () => {
      expect((await call(adminToken, 'get', '/rbac/roles')).body.map((r: Role) => r.id)).to.not.include(role.id);
      expect((await call(adminToken, 'get', `/rbac/roles/${role.id}`)).status).to.equal(404);
      expect((await call(adminToken, 'put', `/rbac/roles/${role.id}`, { name: 'Mine' })).status).to.equal(404);
      expect((await call(adminToken, 'delete', `/rbac/roles/${role.id}`)).status).to.equal(404);
      expect((await call(adminToken, 'post', `/rbac/roles/${role.id}/permissions`, [{ ...scope('get', 'Invoice'), relation: 'all' }])).status).to.equal(404);
      expect((await call(adminToken, 'post', `/users/${member.id}/roles`, { roleId: role.id })).status).to.equal(404);
      expect(await new RBACService().getRolesByIds([role.id])).to.be.empty;

      const taken = await call(adminToken, 'post', '/rbac/roles', { name: 'API-key:999' });
      expect([taken.status, taken.body.code]).to.deep.equal([409, 'RESERVED_ROLE_NAME']);
    });

    it('should survive the nightly role sync', async () => {
      await ensureProductionRoles();
      expect((await call(key.secret, 'get', '/banners')).status).to.equal(200);
    });

    it('should export the keys someone created', async () => {
      const user = await User.findOneOrFail(UserService.getOptions({ id: admin.id }));
      const data = await new UserDataExportService().getUserDataExport(user, []);
      expect(data.apiKeys).to.deep.include({ id: key.id, name: 'Webshop', createdAt: key.createdAt });
      expect(app.specification.validateModel('UserDataExportResponse', JSON.parse(JSON.stringify(data)), true, true).valid).to.equal(true);
    });
  });

  // One write per resource, because each has its own way to use the caller.
  describe('writes with a key', () => {
    let key: ApiKeyWithSecretResponse;
    /** How responses show the key as the one who did something. */
    let integration: object;
    let categoryId: number;
    let vatId: number;
    let productIds: number[];
    let transactions: Transaction[];
    let invoiceUser: User;

    /** Sends a request with the key and checks its status. */
    const write = async (method: Method, path: string, status: number, body?: object) => {
      const res = await call(key.secret, method, path, body);
      expect(res.status, `${method} ${path}: ${JSON.stringify(res.body)}`).to.equal(status);
      return res.body;
    };
    const expectActor = async (action: AuditAction) => {
      const entry = await AuditLogEntry.findOne({ where: { action }, order: { id: 'DESC' } });
      expect(entry?.actor?.id, action).to.equal(key.id);
      expect(entry.actorName, action).to.equal(key.name);
    };

    beforeAll(async () => {
      key = await createKey(EVERY_SCOPE, { name: 'Webshop sync' });
      integration = { id: key.id, firstName: key.name, type: UserType.INTEGRATION };
      const vatGroups = await new VatGroupSeeder().init();
      const categories = await new ProductCategorySeeder().init();
      const products = await new ProductSeeder().init(organ, vatGroups, categories);
      const containers = await new ContainerSeeder().init(organ, products);
      const { barRevision } = await new PointOfSaleSeeder().init(organ, containers);
      invoiceUser = await saveUser({ firstName: 'Invoice', type: UserType.INVOICE });
      await InvoiceUser.save({
        user: invoiceUser, userId: invoiceUser.id, street: 'Street 1', postalCode: '1234AB', city: 'Eindhoven', country: 'NL', automatic: false,
      } as InvoiceUser);
      ({ transactions } = await new TransactionSeeder().init([member, invoiceUser], barRevision));
      vatId = vatGroups.high.id;
      categoryId = categories.beer.id;
      productIds = (await call(adminToken, 'get', '/products')).body.records.map((p: { id: number }) => p.id);
      await ServerSettingsStore.getInstance().setSetting('highVatGroupId', vatId);
    });

    it('should name the key in the audit log, also after a rename and after revoking it', async () => {
      const renamed = await createKey([scope('create', 'Banner')], { name: 'Old name' });
      const banner = { name: 'Banner', duration: 10, active: true, startDate: new Date().toISOString(), endDate: new Date(Date.now() + DAY_MS).toISOString() };
      expect((await call(renamed.secret, 'post', '/banners', banner)).status).to.equal(201);
      await call(adminToken, 'patch', `/api-keys/${renamed.id}`, { revision: 1, name: 'New name' });
      await call(adminToken, 'delete', `/api-keys/${renamed.id}`);

      const res = await call(adminToken, 'get', `/audit-logs?actorId=${renamed.id}`);
      expect(res.body.records).to.have.lengthOf(1);
      const [entry] = res.body.records;
      expect(app.specification.validateModel('AuditLogEntryResponse', entry, false, true).valid).to.equal(true);
      expect(entry.actorName).to.equal('Old name');
      expect(entry.actor).to.deep.include({ id: renamed.id, firstName: 'New name', type: UserType.INTEGRATION });
      expect(entry).to.not.have.property('pointOfSale');
    });

    it('should change banners', async () => {
      const body = { name: 'Banner', duration: 10, active: true, startDate: new Date().toISOString(), endDate: new Date(Date.now() + DAY_MS).toISOString() };
      const { id } = await write('post', '/banners', 201, body);
      await write('patch', `/banners/${id}`, 200, { ...body, name: 'Other' });
      await write('delete', `/banners/${id}`, 204);
      await expectActor(AuditAction.BANNER_DELETE);
    });

    it('should change products, categories, containers and VAT groups', async () => {
      const product = { name: 'Cola', priceInclVat: euros(1), vat: vatId, category: categoryId, alcoholPercentage: 0 };
      const created = await write('post', '/products', 201, { ...product, ownerId: organ.id });
      await write('patch', `/products/${created.id}`, 200, { ...product, priceInclVat: euros(1.2) });
      await expectActor(AuditAction.PRODUCT_UPDATE);
      await write('delete', `/products/${created.id}`, 204);

      const category = await write('post', '/product-categories', 201, { name: 'Snacks' });
      await write('patch', `/product-categories/${category.id}`, 200, { name: 'Snack' });
      await write('delete', `/product-categories/${category.id}`, 204);

      const container = { name: 'Fridge', products: productIds.slice(0, 1), public: true };
      const { id } = await write('post', '/containers', 201, { ...container, ownerId: organ.id });
      await write('put', `/containers/${id}`, 200, { ...container, name: 'Freezer' });
      await write('delete', `/containers/${id}`, 204);

      const vatGroup = { name: 'New rate', percentage: 12, deleted: false, hidden: false };
      const vat = await write('post', '/vat-groups', 201, vatGroup);
      await write('put', `/vat-groups/${vat.id}`, 200, { name: 'Renamed', deleted: false, hidden: true });
      await expectActor(AuditAction.VAT_GROUP_UPDATE);
    });

    it('should change transfers, payment requests and payout requests', async () => {
      const transfer = await write('post', '/transfers', 201, { amount: euros(5), description: 'Correction', toId: member.id });
      await expectActor(AuditAction.TRANSFER_CREATE);
      await write('delete', `/transfers/${transfer.id}`, 204);

      const paymentRequest = () => ({
        forId: member.id, amount: euros(5), expiresAt: new Date(Date.now() + DAY_MS).toISOString(), description: 'From a key',
      });
      const payment = await write('post', '/payment-requests', 201, paymentRequest());
      expect(payment.createdBy).to.deep.include(integration);
      await expectActor(AuditAction.PAYMENT_REQUEST_CREATE);
      await write('post', `/payment-requests/${payment.uuid}/cancel`, 200);
      const paid = await write('post', '/payment-requests', 201, paymentRequest());
      await write('post', `/payment-requests/${paid.uuid}/mark-fulfilled`, 200, { reason: 'Bank transfer' });

      const rich = await saveUser({ firstName: 'Rich', type: UserType.MEMBER });
      await generateBalance(1000, rich.id);
      const payout = { bankAccountNumber: 'NL91ABNA0417164300', bankAccountName: 'Rich', forId: rich.id };
      const closing = await call(key.secret, 'post', '/payout-requests', { ...payout, closeAccount: true });
      expect([closing.status, closing.body.code]).to.deep.equal([400, 'CLOSE_ACCOUNT_NOT_ALLOWED']);
      const denied = await write('post', '/payout-requests', 201, payout);
      await write('post', `/payout-requests/${denied.id}/deny`, 200);
      const approved = await write('post', '/payout-requests', 201, payout);
      const response = await write('post', `/payout-requests/${approved.id}/approve`, 200, { amount: approved.amount });
      expect(response.approvedBy).to.deep.include(integration);
      await expectActor(AuditAction.PAYOUT_REQUEST_UPDATE_STATUS);
    });

    it('should cancel only payout requests of its own', async () => {
      const other = await saveUser({ firstName: 'Other', type: UserType.MEMBER });
      await generateBalance(1000, other.id);
      const { id } = await write('post', '/payout-requests', 201, {
        bankAccountNumber: 'NL91ABNA0417164300', bankAccountName: 'Other', forId: other.id,
      });
      await write('post', `/payout-requests/${id}/cancel`, 403);
    });

    it('should change invoices', async () => {
      const [first, second] = transactions.filter((t) => t.from.id === invoiceUser.id).map((t) => t.id);
      const { totalPriceInclVat: amount } = await write('get', `/transactions/${first}`, 200);
      const body = { forId: invoiceUser.id, transactionIDs: [first], amount, addressee: 'Someone', reference: 'BAC-1', description: 'From a key' };
      const invoice = await write('post', '/invoices', 201, body);
      await write('patch', `/invoices/${invoice.id}`, 200, { state: 'SENT' });
      await expectActor(AuditAction.INVOICE_UPDATE);
      const { invoiceStatuses, currentState } = await write('get', `/invoices/${invoice.id}`, 200);
      expect((currentState ?? invoiceStatuses.at(-1)).changedBy).to.deep.include(integration);
      await write('delete', `/invoices/${invoice.id}`, 204);
      await expectActor(AuditAction.INVOICE_DELETE);

      await write('put', `/invoices/users/${invoiceUser.id}`, 200, { street: 'A', postalCode: 'B', city: 'C', country: 'D', automatic: false });
      const { totalPriceInclVat } = await write('get', `/transactions/${second}`, 200);
      await write('post', '/invoices', 201, { ...body, transactionIDs: [second], amount: totalPriceInclVat, byId: key.id });
    });

    /** A request with the products of an existing purchase. */
    const purchaseLike = async (id: number, from: number, createdBy: number) => {
      const current: TransactionResponse = await write('get', `/transactions/${id}`, 200);
      return {
        from,
        createdBy,
        pointOfSale: { id: current.pointOfSale.id, revision: current.pointOfSale.revision },
        totalPriceInclVat: current.totalPriceInclVat,
        subTransactions: current.subTransactions.map((sub) => ({
          to: sub.to.id,
          container: { id: sub.container.id, revision: sub.container.revision },
          totalPriceInclVat: sub.totalPriceInclVat,
          subTransactionRows: sub.subTransactionRows.map((row) => ({
            product: { id: row.product.id, revision: row.product.revision }, amount: row.amount, totalPriceInclVat: row.totalPriceInclVat,
          })),
        })),
      };
    };

    it('should correct and delete purchases', async () => {
      const { id } = transactions.find((t) => t.from.id === member.id);
      const buyer = await saveUser({ firstName: 'Buyer', type: UserType.MEMBER, canGoIntoDebt: true });
      await write('put', `/transactions/${id}`, 200, await purchaseLike(id, buyer.id, member.id));
      await expectActor(AuditAction.TRANSACTION_UPDATE);
      await write('delete', `/transactions/${id}`, 204);
      await expectActor(AuditAction.TRANSACTION_DELETE);
    });

    it('should sell in its own name where it is a cashier', async () => {
      const { id } = transactions.filter((t) => t.from.id === member.id)[1];
      const buyer = await saveUser({ firstName: 'Customer', type: UserType.MEMBER, canGoIntoDebt: true });
      const cashier = await saveUser({ firstName: 'Cashier', type: UserType.MEMBER });
      const cashierToken = await tokenFor(cashier);
      const asKey = await purchaseLike(id, buyer.id, key.id);
      const asCashier = { ...asKey, createdBy: cashier.id };
      const pointOfSale = await PointOfSale.findOneOrFail({ where: { id: asKey.pointOfSale.id }, relations: { cashierRoles: true } });
      const setAuthentication = (useAuthentication: boolean) => PointOfSaleRevision.update(
        { pointOfSaleId: pointOfSale.id, revision: asKey.pointOfSale.revision }, { useAuthentication },
      );
      const refuse = async (bearer: string, body: object, code: string) => {
        for (const path of ['/transactions', '/transactions/validate']) {
          const res = await call(bearer, 'post', path, body);
          expect([path, res.status, res.body.code]).to.deep.equal([path, 403, code]);
        }
      };

      await setAuthentication(false);
      await refuse(key.secret, asKey, 'NOT_POS_CASHIER');

      const role = await Role.save({ name: 'Webshop cashier' } as Role);
      pointOfSale.cashierRoles = [role];
      await pointOfSale.save();
      await AssignedRole.save([key.id, cashier.id].map((userId) => ({ userId, roleId: role.id } as AssignedRole)));
      const sale = await write('post', '/transactions', 201, asKey);
      expect(sale.from.id).to.equal(buyer.id);
      expect(sale.createdBy).to.deep.include(integration);
      expect((await new BalanceService().getBalance(buyer.id)).amount.amount).to.equal(-asKey.totalPriceInclVat.amount);

      await refuse(key.secret, asCashier, 'NOT_POS_CASHIER');
      expect((await call(cashierToken, 'post', '/transactions', asCashier)).status).to.equal(201);
      await refuse(cashierToken, asKey, 'NOT_POS_CASHIER');
      await write('post', '/transactions', 400, { ...asKey, from: key.id });

      const withoutScope = await createKey([scope('get', 'Transaction')]);
      await AssignedRole.save({ userId: withoutScope.id, roleId: role.id } as AssignedRole);
      expect((await call(withoutScope.secret, 'post', '/transactions', { ...asKey, createdBy: withoutScope.id })).body.code)
        .to.equal('INSUFFICIENT_PERMISSIONS');

      await setAuthentication(true);
      await refuse(key.secret, asKey, 'POS_REQUIRES_AUTHENTICATION');
    });

    it('should charge and waive fines and costs, and write off a debt', async () => {
      const debtor = await saveUser({ firstName: 'Debtor', type: UserType.MEMBER, canGoIntoDebt: true });
      // A fine only counts debts from before the reference date, compared by whole seconds on MariaDB.
      await new TransferService().createTransfer({
        amount: euros(10), description: 'Debt', fromId: debtor.id, toId: 0, createdAt: new Date(Date.now() - 5000).toISOString(),
      });
      const handout = await write('post', '/fines/handouts', 201, { userIds: [debtor.id], referenceDate: new Date().toISOString() });
      expect(handout.createdBy).to.deep.include(integration);
      await expectActor(AuditAction.FINE_HANDOUT);
      await write('post', '/fines/notify/debt', 204, { userIds: [debtor.id] });
      await write('delete', `/fines/${handout.fines[0].id}`, 204);
      await expectActor(AuditAction.FINE_DELETE);

      await write('post', '/write-offs', 201, { toId: debtor.id });
      await expectActor(AuditAction.WRITE_OFF_CREATE);

      const cost = await write('post', '/inactive-administrative-costs', 201, { forId: member.id });
      await write('delete', `/inactive-administrative-costs/${cost.id}`, 204);
      await expectActor(AuditAction.INACTIVE_ADMINISTRATIVE_COST_DELETE);
    });

    it('should settle sellers and store reports', async () => {
      const range = { startDate: '2020-01-01T00:00:00.000Z', endDate: new Date().toISOString() };
      const payout = await write('post', '/seller-payouts', 201, { requestedById: organ.id, reference: 'BAC-2', ...range });
      await write('patch', `/seller-payouts/${payout.id}`, 200, { reference: 'BAC-3' });
      await write('delete', `/seller-payouts/${payout.id}`, 204);
      await expectActor(AuditAction.SELLER_PAYOUT_DELETE);

      const report = { fromDate: range.startDate, toDate: range.endDate, reference: 'Report' };
      for (const path of ['/fines/reports', '/inactive-administrative-costs/reports']) {
        const { id } = await write('post', path, 201, report);
        await write('patch', `${path}/${id}`, 200, { reference: 'Other' });
      }
      await expectActor(AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_UPDATE);
    });

    it('should change settings and preferences', async () => {
      await write('put', '/server-settings/wrapped-enabled', 204, { enabled: true });
      await expectActor(AuditAction.SERVER_SETTING_UPDATE);
      await write('patch', `/users/${organ.id}/organ-settings`, 200, { themeTier: 'committee' });

      const { records } = await write('get', `/user-notification-preferences?userId=${member.id}&isMandatory=false`, 200);
      const [preference] = records;
      await write('patch', `/user-notification-preferences/${preference.id}`, 200, { enabled: !preference.enabled });
      await expectActor(AuditAction.USER_UPDATE_NOTIFICATION_PREFERENCE);
    });

    it('should reach the routes for tasks, card payments and Wrapped', async () => {
      await write('post', '/tasks/999999/retry', 404);
      await write('post', '/terminal-payments/999999/cancel', 404);
      expect((await call(key.secret, 'post', `/users/${member.id}/wrapped`)).status).to.not.equal(403);
    });

    it('should answer endpoints about the caller with the key itself', async () => {
      const res = await call(key.secret, 'get', '/balances');
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.include({ id: key.id, amount: { amount: 0, currency: 'EUR', precision: 2 } });
      expect((await call(key.secret, 'get', '/balances/all')).body.records).to.not.be.empty;
    });
  });
});
