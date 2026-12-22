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
 * Vitest setup file.
 *
 * Loaded once per test run via `setupFiles` in `vitest.config.mts`. This
 * file is intentionally side-effect-only and must NOT be imported by
 * non-test code. Pure utilities (truncateAllTables, generateKeys) live in
 * `test/helpers/`.
 */

import { generateKeyPairSync } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import chai, { use } from 'chai';
import chaiSwag from 'chai-swag';
import chaiHttp from 'chai-http';
import chaiAsPromised from 'chai-as-promised';
import chaiSorted from 'chai-sorted';
import deepEqualInAnyOrder from 'deep-equal-in-any-order';
import dinero from 'dinero.js';
import sinonChai from 'sinon-chai';
import { config } from 'dotenv';
import Config from '../src/config';
import { getConfiguredLogger } from '../src/helpers/logging';
import initializeDiskStorage from '../src/files/initialize';
import { loopbackHost } from './helpers/network-helpers';

// Root hooks (registers Vitest beforeAll/beforeEach/afterEach/afterAll globally)
import './root-hooks';

use(chaiAsPromised);
use(chaiHttp);
use(chaiSwag);
use(sinonChai);
use(chaiSorted);
use(deepEqualInAnyOrder);

// chai-http starts a server for each request(app) and agent(app), and sends requests to 127.0.0.1.
// With test files running in parallel, that can reach another worker's server (see loopbackHost).
// Report the loopback address the server is bound to, so chai-http sends the request there instead.
// chai is shared by all test files in a worker and this file runs for each, so wrap only once.
const listenOnLoopback = (app: unknown) => {
  if (typeof app !== 'function') return app;
  const server = http.createServer(app as http.RequestListener).listen(0);
  const address = server.address.bind(server);
  server.address = () => {
    const bound = address();
    return bound && typeof bound === 'object' ? { ...bound, address: loopbackHost(bound) } : bound;
  };
  return server;
};

const chaiHttpRequest = chai.request;
if (!('usesLoopbackHost' in chaiHttpRequest)) {
  const request = (app: unknown) => chaiHttpRequest(listenOnLoopback(app) as string);
  const agent = (app: unknown) => chaiHttpRequest.agent(listenOnLoopback(app) as string);
  chai.request = Object.assign(request, chaiHttpRequest, { agent, usesLoopbackHost: true });
}

config({ quiet: true });
process.env.NODE_ENV = 'test';
if (!process.env.LOG_LEVEL) {
  process.env.LOG_LEVEL = 'OFF';
}
if (!process.env.NAME) {
  process.env.NAME = 'sudosos-test';
}
if (!process.env.SMTP_FROM) {
  process.env.SMTP_FROM = 'SudoSOS <no-reply@example.test>';
}
if (!process.env.SMTP_HOST) {
  process.env.SMTP_HOST = 'localhost';
}
if (!process.env.SMTP_PORT) {
  process.env.SMTP_PORT = '1025';
}
if (process.env.SMTP_USERNAME && !process.env.SMTP_PASSWORD) {
  process.env.SMTP_PASSWORD = 'test-password';
}
if (process.env.SMTP_PASSWORD && !process.env.SMTP_USERNAME) {
  process.env.SMTP_USERNAME = 'test-user';
}
if (!process.env.BCRYPT_ROUNDS) {
  process.env.BCRYPT_ROUNDS = '4';
}
if (!process.env.BCRYPT_ROUNDS_PIN) {
  process.env.BCRYPT_ROUNDS_PIN = '1';
}
if (!process.env.JWT_KEY_PATH) {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: {
      type: 'spki',
      format: 'pem',
    },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
    },
  });
  const jwtKeyPath = path.join(os.tmpdir(), `sudosos-test-jwt-${process.pid}.pem`);
  fs.writeFileSync(jwtKeyPath, privateKey, 'utf-8');
  process.env.JWT_KEY_PATH = jwtKeyPath;

  process.on('exit', () => {
    try { fs.unlinkSync(jwtKeyPath); } catch { /* already removed */ }
  });
}
if (!process.env.TYPEORM_CONNECTION || (process.env.TYPEORM_CONNECTION === 'better-sqlite3' && !(process.env.SKIP_SQLITE_DEFAULTS === 'true'))) {
  console.log('Setting sqlite defaults');
  process.env.HTTP_PORT = '3001';
  process.env.TYPEORM_CONNECTION = 'better-sqlite3';
  process.env.TYPEORM_DATABASE = ':memory:';
  process.env.TYPEORM_SYNCHRONIZE = 'true';
}

// With TYPEORM_TEST_WORKERS > 1 on MariaDB, give each Vitest fork slot its own database
// (`<base>-w<poolId>`, created and migrated by test/helpers/prepare-worker-databases.ts).
// Remember the base name on globalThis so re-running setup.ts across files under
// `isolate: false` does not append `-w<poolId>` repeatedly.
const TEST_DB_BASE_KEY = Symbol.for('sudosos.testDbBase');
const globalState = globalThis as typeof globalThis & { [TEST_DB_BASE_KEY]?: string };
const workerCount = Number(process.env.TYPEORM_TEST_WORKERS);
if (
  process.env.TYPEORM_CONNECTION === 'mariadb'
  && Number.isInteger(workerCount) && workerCount > 1
  && process.env.VITEST_POOL_ID
  && process.env.TYPEORM_DATABASE
) {
  if (!globalState[TEST_DB_BASE_KEY]) {
    globalState[TEST_DB_BASE_KEY] = process.env.TYPEORM_DATABASE;
  }
  process.env.TYPEORM_DATABASE = `${globalState[TEST_DB_BASE_KEY]}-w${process.env.VITEST_POOL_ID}`;
}

const originalEnv = process.env;
process.env = new Proxy(originalEnv, {
  set(target, property, value) {
    Config.reset();
    // Node stores environment values as strings.
    // eslint-disable-next-line no-param-reassign
    target[property as string] = value as string;
    return true;
  },
  deleteProperty(target, property) {
    Config.reset();
    // eslint-disable-next-line no-param-reassign
    delete target[property as string];
    return true;
  },
});
Config.reset();

// Tests that write real files need the storage folders, which a fresh checkout lacks.
initializeDiskStorage();

dinero.defaultCurrency = 'EUR';
dinero.defaultPrecision = 2;

// Silent in-dependency logs, unless really wanted by the environment.
const logger = getConfiguredLogger('Console');
logger.level = process.env.LOG_LEVEL;
console.log = (message: any, ...additional: any[]) => logger.debug(message, ...additional);
