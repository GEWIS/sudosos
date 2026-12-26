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
 * @module internal/ldap
 */

import { Client, EqualityFilter, SearchResult } from 'ldapts';
import { In } from 'typeorm';
import log4js, { Logger } from 'log4js';
import LDAPAuthenticator from '../entity/authenticator/ldap-authenticator';
import User, { UserType } from '../entity/user/user';
import { bindUser, LDAPGroup, LDAPResponse, LDAPResult, LDAPUser, userFromLDAP } from '../helpers/ad';
import AuthenticationService from './authentication-service';
import RoleManager from '../rbac/role-manager';
import WithManager, { runInTransaction } from '../database/with-manager';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import Gewis from '../gewis/gewis';
import Config from '../config';
import { applyConfiguredLogLevel } from '../helpers/logging';
import { NotFoundError } from '../errors';

export default class ADService extends WithManager {
  private static loggerInstance: Logger | undefined;

  private static getLogger(): Logger {
    if (!ADService.loggerInstance) {
      ADService.loggerInstance = log4js.getLogger('ADService');
      applyConfiguredLogLevel(ADService.loggerInstance);
    }
    return ADService.loggerInstance;
  }

  /**
   * Creates an organ account for an AD shared group and binds the group to it.
   * @param sharedUser - The AD group to create an account for.
   */
  async toSharedUser(sharedUser: LDAPGroup): Promise<User> {
    return runInTransaction(this.manager, async (manager) => {
      const account = await manager.save(User, {
        firstName: sharedUser.displayName,
        lastName: '',
        type: UserType.ORGAN,
        active: true,
        tosRequired: false,
      });
      await bindUser(manager, sharedUser, account);
      await new AuditService(manager).log(SystemActor.LDAP_SYNC, {
        action: AuditAction.USER_CREATE,
        entityType: AuditEntityType.USER,
        entityId: account.id,
        changes: { type: UserType[account.type] },
      });
      return account;
    });
  }

  /**
   * Creates an integration account for the AD service account and binds it.
   */
  async toServiceAccount(serviceAccount: LDAPUser): Promise<User> {
    return runInTransaction(this.manager, async (manager) => {
      const account = await manager.save(User, {
        firstName: serviceAccount.displayName,
        lastName: '',
        type: UserType.INTEGRATION,
        active: true,
        tosRequired: false,
        canGoIntoDebt: false,
      });

      await bindUser(manager, serviceAccount, account);
      await new AuditService(manager).log(SystemActor.LDAP_SYNC, {
        action: AuditAction.USER_CREATE,
        entityType: AuditEntityType.USER,
        entityId: account.id,
        changes: { type: UserType[account.type] },
      });
      return account;
    });
  }

  /**
   * Creates or binds accounts for unbound LDAP entries.
   * @param ldapUsers - The LDAP entries; those already bound to a user are skipped.
   */
  public async createAccountIfNew(ldapUsers: LDAPUser[]) {
    const filtered = (await this.filterUnboundGUID(ldapUsers)) as LDAPUser[];
    for (const u of filtered) {
      if (u.mNumber) {
        // An mNumber identifies a GEWIS member, so resolve it through the GEWIS flow.
        const gewis = new Gewis(this.manager);
        await gewis.findOrCreateGEWISUserAndBind(u, SystemActor.LDAP_SYNC);
      } else {
        const authService = new AuthenticationService(this.manager);
        await authService.createUserAndBind(u, SystemActor.LDAP_SYNC);
      }
    }
  }

  /**
   * Returns the users bound to the given LDAP entries.
   * @param ldapUsers - The LDAP entries whose bound users to return.
   * @param createIfNew - Creates or binds accounts for unbound entries first.
   */
  public async getUsers(ldapUsers: LDAPUser[],
    createIfNew = false): Promise<User[]> {
    if (createIfNew) await this.createAccountIfNew(ldapUsers);

    const uuids = ldapUsers.map((u) => (u.objectGUID));
    const authenticators = await this.manager.find(LDAPAuthenticator, { where: { UUID: In(uuids) }, relations: {
      user: true,
    } });

    return authenticators.map((u) => u.user);
  }

  /**
   * Returns the LDAP entries whose GUID has no LDAPAuthenticator.
   */
  async filterUnboundGUID(ldapResponses: LDAPResponse[]) {
    const ids = ldapResponses.map((s) => s.objectGUID);
    const auths = await this.manager.find(LDAPAuthenticator, { where: { UUID: In(ids) }, relations: {
      user: true,
    } });
    const existing = auths.map((l: LDAPAuthenticator) => l.UUID);

    // GUIDs are binary, so compare their bytes instead of object identity.
    return ldapResponses.filter((response) =>
      !existing.some((uuid) => Buffer.compare(response.objectGUID, uuid) === 0),
    );
  }

  /**
   * Replaces the members of a shared account with the current members of its AD
   * group, creating accounts for unbound members when needed.
   * @param client - An open LDAP connection.
   * @param sharedAccount - The AD group of the shared account.
   * @throws NotFoundError when no LDAP authenticator exists for the shared account.
   */
  async updateSharedAccountMembership(client: Client, sharedAccount: LDAPGroup): Promise<void> {
    const auth = await this.manager.findOne(LDAPAuthenticator, {
      where: { UUID: sharedAccount.objectGUID },
      relations: { user: true },
    });
    if (!auth) throw new NotFoundError('No authenticator found for shared account');

    const ldapMembers = (await this.getLDAPGroupMembers(client, sharedAccount.dn))
      .searchEntries.map((u) => userFromLDAP(u));

    const members = await this.getUsers(ldapMembers, true);

    await new AuthenticationService(this.manager).setMemberAuthenticator(members, auth.user, SystemActor.LDAP_SYNC);
  }

  /**
   * Replaces the members of the role named after the AD group's cn with the group's
   * current members, creating accounts for unbound members when needed. Roles that
   * are missing or system defaults are left unchanged.
   * @param client - An open LDAP connection.
   * @param ldapRole - The AD group whose cn names the role.
   * @param roleManager - The role manager to update.
   */
  async updateRoleMembership(client: Client, ldapRole: LDAPGroup, roleManager: RoleManager): Promise<void> {
    const ldapMembers = (await this.getLDAPGroupMembers(client, ldapRole.dn))
      .searchEntries.map((u) => userFromLDAP(u));

    const members = await this.getUsers(ldapMembers, true);

    await roleManager.setRoleUsers(members, ldapRole.cn, SystemActor.LDAP_SYNC);
  }

  /**
   * Retrieves the LDAP entry matching the provided GUID, or undefined if there is none.
   * @param client - An open LDAP connection
   * @param guid - The binary `objectGUID` of the entry
   */
  public async getLDAPResponseFromGUID(client: Client, guid: Buffer): Promise<LDAPUser | undefined> {
    const results = await client.search(Config.get().ldap.base, {
      filter: new EqualityFilter({
        attribute: 'objectGUID',
        value: guid,
      }),
      explicitBufferAttributes: ['objectGUID'],
    });

    if (results.searchEntries.length === 0)
      return undefined;

    return userFromLDAP(results.searchEntries[0] as any as LDAPResult);
  }

  /**
   * Gets all LDAP users that are members of the DN group, including through nested
   * groups.
   * @param client - An open LDAP connection.
   * @param dn - The DN of the group whose members to return.
   */
  public getLDAPGroupMembers(client: Client, dn: string):
  Promise<Pick<SearchResult, 'searchReferences'> & { searchEntries: LDAPResult[] }> {
    return client.search(Config.get().ldap.base, {
      filter: `(&(objectClass=user)(objectCategory=person)(memberOf:1.2.840.113556.1.4.1941:=${dn}))`,
      explicitBufferAttributes: ['objectGUID'],
    // This is because `search` returns the most generic response and we want to narrow it down.
    }) as any as Promise<Pick<SearchResult, 'searchReferences'> & { searchEntries: LDAPResult[] }>;
  }

  /**
   * Gets all LDAP entries that have a CN in the given base DN.
   * @param client - An open LDAP connection.
   * @param baseDN - The base DN to search in.
   * @returns The matching entries, or undefined when the search fails.
   */
  public async getLDAPGroups<T>(client: Client, baseDN: string): Promise<T[] | undefined> {
    try {
      const { searchEntries } = await client.search(baseDN, {
        filter: '(CN=*)',
        explicitBufferAttributes: ['objectGUID'],
      });
      return searchEntries.map((e) => (e as any) as T);
    } catch (error) {
      ADService.getLogger().error('ad.get_ldap_groups.failed', error);
      return undefined;
    }
  }
}
