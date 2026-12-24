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

import * as http from 'node:http';
import dinero, { Currency } from 'dinero.js';
import log4js from 'log4js';
import type { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';
import Config from '../../src/config';
import { AppDataSource } from '../../src/database/app-data-source';
import Database from '../../src/database/database';
import initializeDiskStorage from '../../src/files/initialize';
import ServerSettingsStore from '../../src/server-settings/server-settings-store';
import User, { UserType } from '../../src/entity/user/user';
import UserService from '../../src/service/user-service';
import BalanceService from '../../src/service/balance-service';

/** Helpers shared by the Scenario CLI modules. */

let persistentMode = false;
let jsonSink: ((payload: unknown) => void) | null = null;

export function emitJson(payload: unknown): void {
  if (jsonSink) {
    jsonSink(payload);
    return;
  }
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

export async function captureEmitJson<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; payloads: unknown[] }> {
  const payloads: unknown[] = [];
  jsonSink = (payload) => {
    payloads.push(payload);
  };
  try {
    const result = await fn();
    return { result, payloads };
  } finally {
    jsonSink = null;
  }
}

function configureRuntime(): void {
  // Quiet backend info logs so stdout stays valid JSON for callers.
  log4js.configure({
    appenders: { stderr: { type: 'stderr' } },
    categories: { default: { appenders: ['stderr'], level: process.env.SCENARIO_LOG_LEVEL ?? 'error' } },
  });

  const config = Config.get();
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;
  initializeDiskStorage();
}

async function applySqliteVerifyPragmas(
  connection: Awaited<ReturnType<typeof Database.initialize>>,
): Promise<void> {
  const config = Config.get();
  if (config.database.connection !== 'better-sqlite3' || !config.app.isTest) {
    return;
  }
  // Scratch verification databases live in tmpdir and are discarded after the run; WAL +
  // synchronous=OFF avoids per-transaction fsync stalls without weakening SQL isolation.
  await connection.query('PRAGMA journal_mode = WAL');
  await connection.query('PRAGMA synchronous = OFF');
  await connection.query('PRAGMA temp_store = MEMORY');
  await connection.query('PRAGMA busy_timeout = 5000');
}

export async function startPersistentBackend(): Promise<void> {
  configureRuntime();
  const connection = await Database.initialize();
  await applySqliteVerifyPragmas(connection);
  persistentMode = true;
}

export async function stopPersistentBackend(): Promise<void> {
  persistentMode = false;
  ServerSettingsStore.deleteInstance();
  if (AppDataSource.isInitialized) {
    await AppDataSource.destroy();
  }
}

export function parseIntOption(value: string, label: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new Error(`${label} must be an integer (received "${value}").`);
  }
  return parsed;
}

export async function withBackend<T>(
  fn: (connection: Awaited<ReturnType<typeof Database.initialize>>) => Promise<T>,
  options: { dropSchema?: boolean } = {},
): Promise<T> {
  if (persistentMode) {
    const connection = await Database.initialize();
    if (options.dropSchema) {
      await connection.synchronize(true);
      await applySqliteVerifyPragmas(connection);
      ServerSettingsStore.deleteInstance();
    }
    const store = ServerSettingsStore.getInstance();
    if (!store.initialized) {
      await store.initialize();
    }
    return fn(connection);
  }

  configureRuntime();

  const connection = await Database.initialize();
  try {
    await applySqliteVerifyPragmas(connection);
    if (options.dropSchema) {
      await connection.synchronize(true);
      await applySqliteVerifyPragmas(connection);
    }
    const store = ServerSettingsStore.getInstance();
    if (!store.initialized) {
      await store.initialize();
    }
    const result = await fn(connection);
    if (
      process.env.SCENARIO_CHECKPOINT_WAL === '1'
      && Config.get().database.connection === 'better-sqlite3'
    ) {
      await connection.query('PRAGMA wal_checkpoint(TRUNCATE)');
    }
    return result;
  } finally {
    if (connection.isInitialized) {
      await connection.destroy();
    }
  }
}

export function startScenarioHttpServer(
  runCommand: (args: string[]) => Promise<{ exitCode: number; payload: unknown }>,
): Promise<{ port: number; close: () => Promise<void> }> {
  let queue: Promise<void> = Promise.resolve();

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST, GET' });
      res.end();
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      let parsed: { args?: unknown };
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { args?: unknown };
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Invalid JSON body' }));
        return;
      }
      if (!Array.isArray(parsed.args) || !parsed.args.every((item) => typeof item === 'string')) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Expected { args: string[] }' }));
        return;
      }
      const args = parsed.args;

      const task = queue.then(async () => {
        try {
          const { exitCode, payload } = await runCommand(args);
          if (exitCode !== 0) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              ok: false,
              exitCode,
              error: `Scenario command exited with code ${exitCode}: ${args.join(' ')}`,
              payload,
            }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, payload }));
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: message }));
        }
      });
      queue = task.catch(() => {});
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to bind scenario server port')));
        return;
      }
      resolve({
        port: addr.port,
        close: () => new Promise<void>((done) => {
          server.closeAllConnections();
          server.close(() => done());
        }),
      });
    });
  });
}

export async function findUserByEmail(
  manager: Awaited<ReturnType<typeof Database.initialize>>['manager'],
  email: string,
): Promise<User | null> {
  return manager.findOne(User, {
    ...UserService.getOptions({ allowDeleted: false }),
    where: { email, deleted: false },
  });
}

export async function findScenarioActor(manager: EntityManager): Promise<User> {
  const actor = (await findUserByEmail(manager, 'admin@sudosos.nl'))
    ?? (await manager.findOne(User, {
      ...UserService.getOptions({ allowDeleted: false }),
      where: { type: UserType.LOCAL_ADMIN, deleted: false, active: true },
    }))
    ?? (await manager.findOne(User, UserService.getOptions({ allowDeleted: true, allowPos: true })));
  if (!actor) {
    throw new Error('No user found to record as scenario audit actor; run reset first.');
  }
  return actor;
}

/** Change fields of a user through UserService, and return the user as stored now. */
export async function patchUser(
  manager: EntityManager, userId: number, changes: Parameters<UserService['patchUser']>[1], actor: User,
): Promise<User> {
  await new UserService(manager).patchUser(userId, changes, actor);
  return manager.findOneOrFail(User, UserService.getOptions({ id: userId, allowDeleted: true }));
}

export async function getUserBalanceCents(
  manager: Awaited<ReturnType<typeof Database.initialize>>['manager'],
  userId: number,
): Promise<number> {
  const balanceService = new BalanceService(manager);
  const [balances] = await balanceService.getBalances({ ids: [userId], includeDeleted: true });
  return balances[0]?.amount.amount ?? 0;
}

export async function setCreatedAt(
  manager: EntityManager,
  target: EntityTarget<ObjectLiteral>,
  id: number | string,
  createdAt: Date,
): Promise<void> {
  const { tableName, columns } = manager.connection.getMetadata(target);
  const col = columns.find((column) => column.propertyName === 'createdAt');
  if (!col) throw new Error(`No createdAt column on ${tableName}`);
  const { driver } = manager.connection;
  const formatted = driver.preparePersistentValue(createdAt, col);
  await manager.query(
    `UPDATE ${driver.escape(tableName)} SET ${driver.escape(col.databaseName)} = ? WHERE ${driver.escape('id')} = ?`,
    [formatted, id],
  );
}
