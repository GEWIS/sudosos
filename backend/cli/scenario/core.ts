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

import dinero, { Currency } from 'dinero.js';
import log4js from 'log4js';
import type { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';
import Config from '../../src/config';
import Database from '../../src/database/database';
import initializeDiskStorage from '../../src/files/initialize';
import ServerSettingsStore from '../../src/server-settings/server-settings-store';
import User, { UserType } from '../../src/entity/user/user';
import UserService from '../../src/service/user-service';
import BalanceService from '../../src/service/balance-service';

/** Helpers shared by the Scenario CLI modules. */

export function emitJson(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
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
  // Quiet backend info logs so stdout stays valid JSON for callers.
  log4js.configure({
    appenders: { stderr: { type: 'stderr' } },
    categories: { default: { appenders: ['stderr'], level: process.env.SCENARIO_LOG_LEVEL ?? 'error' } },
  });

  const config = Config.get();
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;
  initializeDiskStorage();

  const connection = await Database.initialize();
  try {
    if (options.dropSchema) {
      await connection.synchronize(true);
    }
    const store = ServerSettingsStore.getInstance();
    if (!store.initialized) {
      await store.initialize();
    }
    return await fn(connection);
  } finally {
    if (connection.isInitialized) {
      await connection.destroy();
    }
  }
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
