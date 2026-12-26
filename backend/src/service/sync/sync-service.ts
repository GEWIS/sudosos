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
 * @module internal/sync-service
 */

import WithManager from '../../database/with-manager';

export interface SyncResult {
  skipped: boolean;
  result: boolean;
}

/**
 * Abstract sync service for integrating external data sources into the SudoSOS back-end.
 */
export abstract class SyncService<T> extends WithManager {

  /**
   * Determines whether the entity should be synced using this sync service.
   *
   * Not passing the guard will result in the entity being skipped.
   * A skipped sync does not count as a failure.
   *
   * @param entity - The entity to check.
   * @returns True if the entity should be synced, false otherwise.
   */
  abstract guard(entity: T): Promise<boolean>;

  /**
   * Wraps `sync` so the guard runs before it.
   *
   * @param entity - The entity to check with `guard` and then sync.
   * @param isDryRun - Whether this is a dry run (no actual changes)
   * @returns The result of the sync.
   */
  async up(entity: T, isDryRun: boolean = false): Promise<SyncResult> {
    const guardResult = await this.guard(entity);
    if (!guardResult) return { skipped: true, result: false };

    const result = await this.sync(entity, isDryRun);
    return { skipped: false, result };
  }

  /**
   * Synchronizes the entity with the external data source.
   *
   * @param entity - The entity to synchronize.
   * @param isDryRun - Whether this is a dry run (no actual changes)
   * @returns True if the entity was synchronized, false otherwise.
   * @throws RateLimitedError when the data source limits requests. The sync may be tried again,
   * so throw it before changing anything.
   */
  protected abstract sync(entity: T, isDryRun?: boolean): Promise<boolean>;

  /**
   * Fetches the data from the external data source.
   * `sync` can be seen as a `push` and `fetch` as a `pull`.
   */
  abstract fetch(): Promise<void>;

  /**
   * Called when the SyncService decides that the entity is no longer connected
   * to this sync service and should be removed.
   * This can be used to remove the entity from the database or clean up entities.
   *
   * This should be revertible and idempotent.
   *
   * @param entity - The entity that is no longer connected to this sync service.
   * @param isDryRun - Whether this is a dry run (no actual changes)
   */
  abstract down(entity: T, isDryRun?: boolean): Promise<void>;

  /**
   * Called before a sync batch is started.
   * @throws RateLimitedError when the data source limits requests. The call may be tried again.
   */
  pre(): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Called after a sync batch is finished.
   */
  post(): Promise<void> {
    return Promise.resolve();
  }
}
