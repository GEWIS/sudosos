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

import 'reflect-metadata';
import mysql from 'mysql2/promise';
import { config as loadEnv } from 'dotenv';
import Config from '../../src/config';
import Database from '../../src/database/database';

const SAFE_IDENTIFIER = /^[A-Za-z0-9_-]+$/;

function requireIdentifier(name: string, value: string | undefined): string {
  if (!value || !SAFE_IDENTIFIER.test(value)) {
    throw new Error(`${name} must match ${SAFE_IDENTIFIER}`);
  }
  return value;
}

/**
 * Creates and migrates one MariaDB database per Vitest worker slot:
 * `<TYPEORM_DATABASE>-w1` .. `<TYPEORM_DATABASE>-w<TYPEORM_TEST_WORKERS>`.
 *
 * Uses `MARIADB_ADMIN_USER` and `MARIADB_ADMIN_PASSWORD` when set, falling back
 * to `TYPEORM_USERNAME` and `TYPEORM_PASSWORD`. When connecting as a separate
 * admin user, grants `TYPEORM_USERNAME` all privileges on every worker database.
 */
async function prepareWorkerDatabases(): Promise<void> {
  loadEnv({ quiet: true });

  if (process.env.TYPEORM_CONNECTION !== 'mariadb') {
    throw new Error('prepare-worker-databases requires TYPEORM_CONNECTION=mariadb');
  }

  const workerCount = Number(process.env.TYPEORM_TEST_WORKERS);
  if (!Number.isInteger(workerCount) || workerCount < 2) {
    throw new Error('TYPEORM_TEST_WORKERS must be an integer >= 2');
  }

  const baseDatabase = requireIdentifier('TYPEORM_DATABASE', process.env.TYPEORM_DATABASE);
  const appUser = requireIdentifier('TYPEORM_USERNAME', process.env.TYPEORM_USERNAME);
  const adminUser = process.env.MARIADB_ADMIN_USER || appUser;
  const adminPassword = process.env.MARIADB_ADMIN_PASSWORD || process.env.TYPEORM_PASSWORD;
  const workerDatabases = Array.from({ length: workerCount }, (_, index) => `${baseDatabase}-w${index + 1}`);

  const adminConn = await mysql.createConnection({
    host: process.env.TYPEORM_HOST || '127.0.0.1',
    port: Number(process.env.TYPEORM_PORT || 3306),
    user: adminUser,
    password: adminPassword,
  });

  try {
    await workerDatabases.reduce(async (previous, db) => {
      await previous;
      await adminConn.query(`CREATE DATABASE IF NOT EXISTS \`${db}\``);
      if (adminUser !== appUser) {
        await adminConn.query(`GRANT ALL PRIVILEGES ON \`${db}\`.* TO '${appUser}'@'%'`);
      }
    }, Promise.resolve());
  } finally {
    await adminConn.end();
  }

  await workerDatabases.reduce(async (previous, db) => {
    await previous;
    process.env.TYPEORM_DATABASE = db;
    Config.reset();
    const connection = await Database.initialize();
    try {
      await connection.runMigrations({ transaction: 'all' });
    } finally {
      await connection.destroy();
    }
  }, Promise.resolve());
}

prepareWorkerDatabases().catch((err) => {
  console.error('Failed to prepare worker databases:', err);
  process.exitCode = 1;
});
