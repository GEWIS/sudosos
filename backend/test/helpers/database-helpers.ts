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
 * Database-level test helpers.
 *
 * Lives in `test/helpers/` rather than `test/setup.ts` so it can be imported by
 * non-Vitest callers (e.g. `cli/seed.ts`) without triggering Vitest's setup-time
 * side effects (env mutations, env Proxy, hook registration).
 */

import { DataSource } from 'typeorm';
import { PERSISTENT_TEST_DATABASES } from '../../src/helpers/database';

// Never truncate outside tests. Non-persistent databases (SQLite) are dropped between tests instead.
function shouldTruncate(): boolean {
  if (process.env.NODE_ENV !== 'test') return false;
  return PERSISTENT_TEST_DATABASES.has(process.env.TYPEORM_CONNECTION);
}

export async function truncateAllTables(dataSource: DataSource): Promise<void> {
  if (!shouldTruncate()) return;

  console.log('Starting truncation of all tables...');
  const queryRunner = dataSource.createQueryRunner();

  await queryRunner.connect();

  try {
    // Disable foreign key checks so tables can be truncated in any order.
    await queryRunner.query('SET FOREIGN_KEY_CHECKS = 0;');

    // Only base tables; views cannot be truncated.
    const tables = await queryRunner.query('SHOW FULL TABLES WHERE Table_type = \'BASE TABLE\';');

    for (const table of tables) {
      const tableName = table[Object.keys(table)[0]];
      // Keep the migration history: emptying it makes runMigrations replay the initial
      // migration on the already-migrated MariaDB schema, which cannot roll back DDL.
      if (tableName === 'migrations') continue;
      console.log(`Truncating table: ${tableName}`);
      await queryRunner.query(`TRUNCATE TABLE \`${tableName}\`;`);
    }

    console.log('All tables truncated successfully.');
  } catch (err) {
    console.error('Failed to truncate tables:', err);
    throw err;
  } finally {
    // The connection goes back to the pool, so turn the checks on again even when a truncate failed.
    try {
      await queryRunner.query('SET FOREIGN_KEY_CHECKS = 1;');
    } catch (reEnableErr) {
      console.error('Failed to re-enable foreign key checks:', reEnableErr);
    } finally {
      await queryRunner.release();
    }
  }
}
