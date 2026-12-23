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
 * Runs all pending TypeORM migrations in one transaction, and is started by `pnpm run migrate`.
 * The migrations are in `src/migrations/`. TypeORM only knows the ones that are registered in
 * `src/database/database.ts`.
 *
 * @module internal/migrations
 * @mergeTarget
 */

import { Application } from '../index';
import Database from './database';
import getAppLogger from '../helpers/logging';

export default async function migrate() {
  const application = new Application();
  application.logger = getAppLogger('Migration');
  application.logger.info('database.migrator_starting');

  application.connection = await Database.initialize();

  // Silent in-dependency logs unless really wanted by the environment.
  const logger = getAppLogger('Console');
  console.log = (message: any, ...additional: any[]) => logger.debug(message, ...additional);

  try {
    application.logger.info('database.migrations.started');
    await application.connection.runMigrations({ transaction: 'all' });
    application.logger.info('database.migrations.finished');
  } finally {
    await application.connection.destroy();
  }
}

if (require.main === module) {
  // Only execute the application directly if this is the main execution file.
  const logger = getAppLogger('Migration');
  migrate().catch((e) => {
    logger.error('database.migrations.failed', e);
    // Non-zero exit so callers (CI, `init:migrate`) stop instead of continuing on a half-migrated schema.
    process.exitCode = 1;
  });
}
