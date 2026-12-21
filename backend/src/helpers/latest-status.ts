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
 * This is the module page of the latest-status helper.
 *
 * @module helpers
 */

import { EntityTarget, ObjectLiteral } from 'typeorm';
import { AppDataSource } from '../database/app-data-source';

/**
 * Returns the newest status row, ordered by createdAt and then by id because
 * createdAt alone can tie (MariaDB stores it with second precision).
 * Must order the same way as {@link latestStatusSubQuery}.
 */
export function getLatestStatus<T extends { id: number; createdAt: Date }>(statuses: T[] | undefined): T | undefined {
  return statuses?.reduce<T | undefined>((latest, current) => {
    if (latest === undefined) return current;
    const timeDiff = current.createdAt.getTime() - latest.createdAt.getTime();
    if (timeDiff > 0 || (timeDiff === 0 && current.id > latest.id)) {
      return current;
    }
    return latest;
  }, undefined);
}

/**
 * Returns the id of the newest status row of an owner.
 * Must order the same way as {@link getLatestStatus}.
 */
export function latestStatusSubQuery(status: EntityTarget<ObjectLiteral>, ownerColumn: string, ownerId: string): string {
  return AppDataSource.manager
    .createQueryBuilder(status, 'latestStatus')
    .select('latestStatus.id')
    .where(`latestStatus.${ownerColumn} = ${ownerId}`)
    .orderBy('latestStatus.createdAt', 'DESC')
    .addOrderBy('latestStatus.id', 'DESC')
    .limit(1)
    .getSql();
}
