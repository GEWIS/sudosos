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
 * This is the module page of the health-service.
 *
 * @module internal/health
 */

import Redis from 'ioredis';
import { AppDataSource } from '../database/app-data-source';
import { ReadinessResponse } from '../controller/response/server-status-response';

export const READINESS_CHECK_TIMEOUT_MS = 2_000;

async function passesWithin(check: () => Promise<unknown>, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([check().then(() => true, () => false), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export default class HealthService {
  /**
   * @param redisConnection - `undefined` when the server runs without Redis,
   *                          which is allowed outside production.
   */
  public static async getReadiness(redisConnection?: Redis): Promise<ReadinessResponse> {
    const [databaseUp, redisUp] = await Promise.all([
      passesWithin(() => AppDataSource.query('SELECT 1'), READINESS_CHECK_TIMEOUT_MS),
      redisConnection
        // ioredis queues commands while disconnected (maxRetriesPerRequest: null),
        // so only ping when the connection is ready, or the check would hang.
        ? passesWithin(async () => {
          if (redisConnection.status !== 'ready') throw new Error('Redis connection is not ready');
          await redisConnection.ping();
        }, READINESS_CHECK_TIMEOUT_MS)
        : Promise.resolve(undefined),
    ]);

    let redis: ReadinessResponse['redis'] = 'disabled';
    if (redisUp !== undefined) redis = redisUp ? 'up' : 'down';

    return {
      ready: databaseUp && redis !== 'down',
      database: databaseUp ? 'up' : 'down',
      redis,
    };
  }
}
