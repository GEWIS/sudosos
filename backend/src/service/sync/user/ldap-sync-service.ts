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
 * @module internal/ldap-sync-service
 */

import User, { UserType } from '../../../entity/user/user';
import { Client } from 'ldapts';
import ADService from '../../ad-service';
import LDAPAuthenticator from '../../../entity/authenticator/ldap-authenticator';
import RoleManager from '../../../rbac/role-manager';
import { EntityManager } from 'typeorm';
import { getLDAPConnection, LDAPGroup, LDAPUser } from '../../../helpers/ad';
import RBACService from '../../rbac-service';
import log4js, { Logger } from 'log4js';
import { UserSyncService } from './user-sync-service';
import Config from '../../../config';
import Role from '../../../entity/rbac/role';
import BalanceService from '../../balance-service';
import UserService from '../../user-service';
import AuthenticationService from '../../authentication-service';
import AuditService from '../../audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../../../entity/audit/audit-log-entry';
import { runInTransaction } from '../../../database/with-manager';
import { ConfigurationError, OpenDepositsError } from '../../../errors';

export default class LdapSyncService extends UserSyncService {
  targets = [UserType.ORGAN, UserType.MEMBER, UserType.INTEGRATION];

  // Is set in the `pre` function.
  private ldapClient?: Client;

  private readonly adService: ADService;

  private readonly roleManager: RoleManager;

  private readonly createClient: () => Promise<Client | undefined>;

  private logger: Logger = log4js.getLogger('LdapSyncService');

  constructor(
    roleManager: RoleManager,
    adService?: ADService,
    manager?: EntityManager,
    createClient: () => Promise<Client | undefined> = getLDAPConnection,
  ) {
    if (!Config.get().ldap.enabled) throw new ConfigurationError('LDAP is not enabled');

    super(manager);
    this.configureLogger(this.logger);
    this.roleManager = roleManager;
    this.adService = adService ?? new ADService(this.manager);
    this.createClient = createClient;
  }

  async guard(user: User): Promise<boolean> {
    if (!await super.guard(user)) return false;

    // Only sync accounts bound to an LDAPAuthenticator so manually created
    // INTEGRATION/ORGAN accounts are never soft-deleted by nightly sync.
    const ldapAuth = await this.manager.findOne(LDAPAuthenticator, { where: { user: { id: user.id } } });
    return !!ldapAuth;
  }

  /**
   * Syncs a user from their LDAPAuthenticator, updating only organs and integrations.
   * @param user - The user to update. A member with an LDAP account counts as synced, but is not changed.
   * @param isDryRun - Whether this is a dry run (no actual changes)
   */
  async sync(user: User, isDryRun: boolean = false): Promise<boolean> {
    const ldapAuth = await this.manager.findOne(LDAPAuthenticator, { where: { user: { id: user.id } } });
    if (!ldapAuth) return false;

    const ldapUser = await this.adService.getLDAPResponseFromGUID(this.ldapClient, ldapAuth.UUID);
    if (!ldapUser) return false;

    // For members, we fetch user info from the GEWISDB
    // Therefore we do not need to update the user
    // But we do return true to indicate that the user is "bound" to the LDAP
    if (user.type === UserType.MEMBER) return true;

    if (!isDryRun) {
      const before = {
        firstName: user.firstName,
        lastName: user.lastName,
        canGoIntoDebt: user.canGoIntoDebt,
        tosRequired: user.tosRequired,
        active: user.active,
      };
      const after = {
        firstName: ldapUser.displayName ?? user.firstName,
        lastName: '',
        canGoIntoDebt: false,
        tosRequired: false,
        active: true,
      };
      const changes = UserService.diffForAudit(before, after);
      if (changes) {
        this.logger.trace('ldap_sync.update_user', { id: user.id });
        await runInTransaction(this.manager, async (manager) => {
          Object.assign(user, after);
          await manager.save(user);
          await new AuditService(manager).log(SystemActor.LDAP_SYNC, {
            action: AuditAction.USER_UPDATE,
            entityType: AuditEntityType.USER,
            entityId: user.id,
            changes,
          });
        });
      }
    }

    return true;
  }

  /**
   * Unbinds the user from LDAP: removes the authenticator and closes non-member accounts.
   * @param user - The user to unbind. Members only lose the authenticator; other accounts are closed.
   * @param isDryRun - Whether this is a dry run (no actual changes)
   */
  async down(user: User, isDryRun: boolean = false): Promise<void> {
    this.logger.trace('ldap_sync.down', { id: user.id });
    const ldapAuth = await this.manager.findOne(LDAPAuthenticator, { where: { user: { id: user.id } } });
    if (ldapAuth && !isDryRun) {
      await runInTransaction(this.manager, async (manager) => {
        await manager.delete(LDAPAuthenticator, { userId: user.id });
        await new AuditService(manager).log(SystemActor.LDAP_SYNC, {
          action: AuditAction.USER_DELETE_AUTHENTICATOR,
          entityType: AuditEntityType.USER,
          entityId: user.id,
          changes: { authenticator: 'ldap' },
        });
      });
    }

    // For members, we only remove the authenticator.
    if (user.type === UserType.MEMBER) return;

    const currentBalance = await new BalanceService(this.manager).getBalance(user.id);
    const shouldDelete = currentBalance.amount.amount === 0;
    if (!shouldDelete) {
      this.logger.warn('ldap_sync.down.non_zero_balance', {
        id: user.id,
        balance: currentBalance.amount.amount,
      });
    }

    if (!isDryRun) {
      if (user.type === UserType.ORGAN) {
        await new AuthenticationService(this.manager).setMemberAuthenticator([], user, SystemActor.LDAP_SYNC);
      }
      try {
        const resolvedDepositIds = shouldDelete ? await new UserService(this.manager).resolveOpenDeposits(user.id) : [];
        await this.closeUser(user, shouldDelete, SystemActor.LDAP_SYNC, resolvedDepositIds);
      } catch (e) {
        if (!(e instanceof OpenDepositsError) || !shouldDelete) throw e;
        // An open deposit blocks deletion; deactivate the account so it cannot
        // keep being used while the deposit settles.
        this.logger.warn('ldap_sync.down.open_deposits', { id: user.id, depositIds: e.depositIds });
        await this.closeUser(user, false, SystemActor.LDAP_SYNC);
      }
    }
  }


  /**
   * Fetches all shared accounts from AD and creates them in SudoSOS.
   * Also updates the membership of the shared accounts.
   * @private
   */
  private async fetchSharedAccounts(): Promise<void> {
    this.logger.debug('ldap_sync.fetch_shared_accounts');
    const sharedAccounts = await this.adService.getLDAPGroups<LDAPGroup>(
      this.ldapClient, Config.get().ldap.sharedAccountFilter);
    if (!sharedAccounts) {
      this.logger.warn('ldap_sync.fetch_shared_accounts.none_found');
      return;
    }

    const newSharedAccounts = (await this.adService.filterUnboundGUID(sharedAccounts)) as LDAPGroup[];
    this.logger.trace('ldap_sync.fetch_shared_accounts.found', { count: newSharedAccounts.length });
    for (const sharedAccount of newSharedAccounts) {
      await this.adService.toSharedUser(sharedAccount);
    }

    for (const sharedAccount of sharedAccounts) {
      await this.adService.updateSharedAccountMembership(this.ldapClient, sharedAccount);
    }
  }

  /**
   * Replaces the members of each matched role with the members of its AD group.
   * Roles are matched using the CN of the AD group, ignoring case. System default
   * roles are never synced.
   *
   * If an AD user has a role but no account yet, the account is created.
   *
   * Every matched role gets `ldapGroup` set to the group's CN; roles that are no longer
   * matched get it cleared. Nothing is marked or cleared when the AD groups could not be fetched.
   *
   * @private
   */
  private async fetchUserRoles(): Promise<void> {
    this.logger.debug('ldap_sync.fetch_roles');
    const roles = await this.adService.getLDAPGroups<LDAPGroup>(
      this.ldapClient, Config.get().ldap.roleFilter);
    if (!roles) {
      this.logger.warn('ldap_sync.fetch_roles.none_found');
      return;
    }

    const [dbRoles] = await new RBACService(this.manager).getRoles();
    // System default roles come from user types and organs, never from AD groups.
    const systemRoleNames = new Set(dbRoles.filter((r) => r.systemDefault).map((r) => r.name.toLowerCase()));
    const dbRoleNames = new Set(dbRoles.filter((r) => !r.systemDefault).map((r) => r.name.toLowerCase()));

    roles.filter((ldapRole) => systemRoleNames.has(ldapRole.cn.toLowerCase())).forEach((ldapRole) => {
      this.logger.warn('ldap_sync.role_is_system_default', { role: ldapRole.cn });
    });

    const nonLocalRoles = roles.filter((ldapRole) => !dbRoleNames.has(ldapRole.cn.toLowerCase())
      && !systemRoleNames.has(ldapRole.cn.toLowerCase()));
    nonLocalRoles.forEach(ldapRole => {
      this.logger.warn('ldap_sync.role_missing_locally', { role: ldapRole.cn });
    });

    const localRoles = roles.filter((ldapRole) => dbRoleNames.has(ldapRole.cn.toLowerCase()));
    this.logger.trace('ldap_sync.fetch_roles.found', { count: localRoles.length });
    await this.updateRoleLdapGroups(dbRoles, new Map(localRoles.map((ldapRole) => [ldapRole.cn.toLowerCase(), ldapRole.cn])));
    for (const ldapRole of localRoles) {
      this.logger.trace('ldap_sync.update_role', { role: ldapRole.cn });
      await this.adService.updateRoleMembership(this.ldapClient, ldapRole, this.roleManager);
    }
  }

  /**
   * Sets `ldapGroup` on every non-system-default role whose name matches a fetched AD
   * group CN ignoring case, storing the group's own CN, and clears it on every other
   * role that still has one.
   * @param dbRoles - All roles in the database.
   * @param matchedGroups - The fetched AD group CNs that match a role name, keyed by lower-cased name.
   * @private
   */
  private async updateRoleLdapGroups(dbRoles: Role[], matchedGroups: Map<string, string>): Promise<void> {
    for (const role of dbRoles) {
      const ldapGroup = matchedGroups.get(role.name.toLowerCase());
      if (!role.systemDefault && ldapGroup !== undefined && role.ldapGroup !== ldapGroup) {
        await runInTransaction(this.manager, async (manager) => {
          await manager.update(Role, { name: role.name, systemDefault: false }, { ldapGroup });
          await new AuditService(manager).log(SystemActor.LDAP_SYNC, {
            action: AuditAction.ROLE_UPDATE,
            entityType: AuditEntityType.ROLE,
            entityId: role.id,
            changes: AuditService.diff({ ldapGroup: role.ldapGroup }, { ldapGroup }),
          });
        });
      }
    }

    const staleRoles = dbRoles
      .filter((role) => role.ldapGroup != null
        && (role.systemDefault || !matchedGroups.has(role.name.toLowerCase())));
    for (const role of staleRoles) {
      this.logger.trace('ldap_sync.clear_role_ldap_group', { roleId: role.id });
      await runInTransaction(this.manager, async (manager) => {
        await manager.update(Role, { id: role.id }, { ldapGroup: null });
        await new AuditService(manager).log(SystemActor.LDAP_SYNC, {
          action: AuditAction.ROLE_UPDATE,
          entityType: AuditEntityType.ROLE,
          entityId: role.id,
          changes: AuditService.diff({ ldapGroup: role.ldapGroup }, { ldapGroup: null }),
        });
      });
    }
  }

  /**
   * Fetches all service accounts from LDAP and creates them locally.
   *
   * @private
   */
  private async fetchServiceAccounts(): Promise<void> {
    this.logger.debug('ldap_sync.fetch_service_accounts');
    const serviceAccounts = (await this.adService.getLDAPGroupMembers(
      this.ldapClient, Config.get().ldap.serviceAccountFilter)).searchEntries;

    const newServiceAccounts = await this.adService.filterUnboundGUID(serviceAccounts);
    this.logger.trace('ldap_sync.fetch_service_accounts.found', { count: newServiceAccounts.length });
    for (const serviceAccount of newServiceAccounts) {
      await this.adService.toServiceAccount(serviceAccount as LDAPUser);
    }
  }

  /**
   * LDAP fetch retrieves organs, service accounts, and user roles from AD.
   */
  async fetch(): Promise<void> {
    this.logger.trace('ldap_sync.fetch');
    const config = Config.get();

    if (!config.ldap.sharedAccountFilter) {
      this.logger.warn('ldap_sync.fetch_shared_accounts.skipped', { missing: 'LDAP_SHARED_ACCOUNT_FILTER' });
    } else {
      await this.fetchSharedAccounts();
    }

    if (!config.ldap.roleFilter) {
      this.logger.warn('ldap_sync.fetch_roles.skipped', { missing: 'LDAP_ROLE_FILTER' });
    } else {
      await this.fetchUserRoles();
    }

    if (!config.ldap.serviceAccountFilter) {
      this.logger.warn('ldap_sync.fetch_service_accounts.skipped', { missing: 'LDAP_SERVICE_ACCOUNT_FILTER' });
    } else {
      await this.fetchServiceAccounts();
    }
  }

  async pre(): Promise<void> {
    const client = await this.createClient();
    if (!client) throw new Error('Failed to establish LDAP connection');
    this.ldapClient = client;
  }

  async post(): Promise<void> {
    if (this.ldapClient) {
      await this.ldapClient.unbind();
      this.ldapClient = undefined;
    }
  }
}
