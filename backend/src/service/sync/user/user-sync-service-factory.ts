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
 * @module internal/user-sync-service-factory
 */

import SyncServiceFactory, { SyncServiceFactoryOptions } from '../sync-service-factory';
import { UserSyncService } from './user-sync-service';
import LdapSyncService from './ldap-sync-service';
import GewisDBSyncService from '../../../gewis/service/gewisdb-sync-service';
import User from '../../../entity/user/user';
import Config from '../../../config';
import { ConfigurationError } from '../../../errors';

export enum UserSyncServiceType {
  LDAP = 'ldap',
  GEWISDB = 'gewisdb',
}

export interface UserSyncServiceFactoryOptions extends SyncServiceFactoryOptions {
  serviceFilter?: UserSyncServiceType | UserSyncServiceType[];
}

export default class UserSyncServiceFactory extends SyncServiceFactory<User, UserSyncService> {
  public createSyncServices(options: UserSyncServiceFactoryOptions): UserSyncService[] {
    const { roleManager, manager, serviceFilter } = options;
    const syncServices: UserSyncService[] = [];
    const availableServices = this.getAvailableServices();

    const servicesToCreate = this.determineServicesToCreate(serviceFilter);

    if (servicesToCreate.includes(UserSyncServiceType.LDAP) && availableServices.ldap) {
      if (!roleManager) {
        throw new ConfigurationError('RoleManager is required for LDAP sync service');
      }
      const ldapSyncService = new LdapSyncService(roleManager, undefined, manager);
      syncServices.push(ldapSyncService);
    }

    if (servicesToCreate.includes(UserSyncServiceType.GEWISDB) && availableServices.gewisdb) {
      const gewisDBSyncService = new GewisDBSyncService(undefined, undefined, manager);
      syncServices.push(gewisDBSyncService);
    }

    return syncServices;
  }

  /**
   * Returns which user sync services the environment configuration enables.
   */
  public getAvailableServices(): { ldap: boolean; gewisdb: boolean } {
    const config = Config.get();
    return {
      ldap: config.ldap.enabled,
      gewisdb: !!(config.gewis.gewisdbApiKey && config.gewis.gewisdbApiUrl),
    };
  }

  /**
   * Returns the service types to create, defaulting to all supported types without a filter.
   * @throws ConfigurationError when the filter names an unsupported service type.
   */
  private determineServicesToCreate(serviceFilter?: UserSyncServiceType | UserSyncServiceType[]): UserSyncServiceType[] {
    const filterArray = serviceFilter == null
      ? []
      : Array.isArray(serviceFilter) ? serviceFilter : [serviceFilter];

    if (filterArray.length === 0) {
      return [UserSyncServiceType.LDAP, UserSyncServiceType.GEWISDB];
    }
    
    const supportedServices: UserSyncServiceType[] = [UserSyncServiceType.LDAP, UserSyncServiceType.GEWISDB];
    const invalidServices = filterArray.filter(service => !supportedServices.includes(service));
    
    if (invalidServices.length > 0) {
      throw new ConfigurationError(`Unsupported sync service types: ${invalidServices.join(', ')}. Supported types: ${supportedServices.join(', ')}`);
    }

    return filterArray;
  }
}
