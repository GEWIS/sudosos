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
 * @module internal/sync-service-factory
 */

import { SyncService } from './sync-service';
import RoleManager from '../../rbac/role-manager';
import { EntityManager } from 'typeorm';

/**
 * Generic sync service type identifier.
 * Concrete factories should define their own specific service types.
 */
export type SyncServiceType = string;

export interface SyncServiceFactoryOptions {
  roleManager?: RoleManager;
  manager?: EntityManager;
  serviceFilter?: SyncServiceType | SyncServiceType[];
}

/**
 * Base class for factories that create sync services.
 * 
 * @template T The entity type that the sync services operate on
 * @template S The specific sync service type that extends SyncService
 */
export default abstract class SyncServiceFactory<T, S extends SyncService<T>> {
  public abstract createSyncServices(options: SyncServiceFactoryOptions): S[];

  /**
   * Returns which sync services are enabled by the current environment configuration.
   */
  public abstract getAvailableServices(): Record<string, boolean>;
}
