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
 * This is the module page of the app-data-source.
 *
 * @module internal/database
 */

import { DataSource } from 'typeorm';

/**
 * The data source the application runs on. `Database.initialize()` replaces it
 * with the configured one; until then it is an empty in-memory placeholder.
 *
 * It lives apart from `database.ts`, which lists every entity, migration and
 * subscriber: services import this module, and subscribers import services.
 */
export let AppDataSource = new DataSource({
  type: 'better-sqlite3',
  database: ':memory:',
  synchronize: true,
  logging: false,
  migrations: [],
  entities: [],
  subscribers: [],
});

export function setAppDataSource(dataSource: DataSource): void {
  AppDataSource = dataSource;
}
