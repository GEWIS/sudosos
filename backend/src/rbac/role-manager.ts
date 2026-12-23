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
 * This is the module page of the rbac role manager.
 *
 * @module rbac
 */

import User, { UserType } from '../entity/user/user';
import AssignedRole from '../entity/rbac/assigned-role';
import Role from '../entity/rbac/role';
import { Logger } from 'log4js';
import { getConfiguredLogger } from '../helpers/logging';
import Permission from '../entity/rbac/permission';
import { EntityManager, In } from 'typeorm';
import OrganMembership from '../entity/organ/organ-membership';
import { SELLER_ROLE } from './default-roles';
import { AllowedAttribute } from './role-definitions';
import AuditService, { AuditActor } from '../service/audit-service';
import RBACService from '../service/rbac-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

/**
 * The role manager is responsible for the management of registered roles in the system,
 * and performing access checks based on user roles and user access.
 */
export default class RoleManager {
  private logger: Logger;

  constructor() {
    this.logger = getConfiguredLogger('RoleManager');
  }

  public async initialize() {
    // Placeholder for possible (future) asynchronous logic to initialize the role manager
    return this;
  }

  /**
   * Performs an access check for the given parameters.
   * This method can be used to verify if a user with the given role(s)
   * is permitted to perform the given action (eg. create, read, update, delete) on the given
   * properties of the given data entity, to which the user has the given relations.
   *
   * @param roles - The role name or list of role names to perform the check for.
   *    If a single role is supplied as string, it is converted to a list.
   * @param action - The action on the entity to check access for.
   *    Commonly used actions are 'create', 'read', 'update', and 'delete'.
   * @param relations - The ownership relations towards the object.
   *    The ownership relations describes the status of the user related to the object:
   *    the user can be the owner, creator, editor, or not related at all.
   *    Commonly used ownership relations are 'own', 'created' and 'all'.
   * @param entity - The entity type name of the object. Most often this is a
   *    database entity, but it could also be a computed entity such as 'balance'.
   * @param attributes - The list of attributes to access. The wildcard '*' can be
   *    used to verify that the user is allowed to access all properties. An empty list
   *    still requires a permission for the given action, relation and entity.
   * @param manager - Optional transaction entity manager to query permissions with.
   * @returns {boolean} - True if access is allowed, false otherwise.
   */
  public async can(
    roles: string | string[],
    action: string,
    relations: string | string[],
    entity: string,
    attributes: AllowedAttribute[],
    manager?: EntityManager,
  ): Promise<boolean> {
    // Convert roles to array if a single role is given.
    let rolesArray: string[];
    if (typeof roles === 'string') {
      rolesArray = [roles];
    } else {
      rolesArray = roles;
    }

    // Add the relation "all" to the relations, because if you have permission to access "all",
    // it does not matter what the given relation is.
    // Copy, so the caller's array is not changed.
    const relationsArray = typeof relations === 'string' ? [relations] : [...relations];
    if (!relationsArray.includes('all')) {
      relationsArray.push('all');
    }

    // Given the entity, action and relation, try to find whether such a permission exists for the
    // given roles.
    const findOptions = { where: {
      entity, action, relation: In(relationsArray), role: { name: In(rolesArray) },
    } };
    const applicablePermissions = await (manager
      ? manager.find(Permission, findOptions)
      : Permission.find(findOptions));

    // No matching permission means no access, also when no attributes are asked.
    if (applicablePermissions.length === 0) {
      return false;
    }

    // For all found permission records, get a single list of all attributes the user is allowed to access
    const allAttributes = applicablePermissions.map((perm) => perm.attributes).flat();

    // If the user has a wildcard as attribute, they are allowed to access everything, so return true.
    const hasStar = allAttributes.some((a) => a === '*');
    if (hasStar) {
      return true;
    }

    // Find all attributes that the user should have, but the current set of permissions does not provide
    const disallowedAttributes = attributes.filter((a) => !allAttributes.includes(a));
    // Return whether the user is allowed to access all attributes
    return disallowedAttributes.length === 0;
  }

  /**
   * Returns all the ORGANS the user has rights over
   * @param user
   */
  public async getUserOrgans(user: User) {
    const organs = (await OrganMembership.find({ where: { user: { id: user.id } }, relations: {
      organ: true,
    } })).map((organ) => organ.organ);
    return organs.filter((organ) => organ.type === UserType.ORGAN && !organ.deleted);
  }

  /**
   * Get all role names for which the given user passes the assignment check.
   * @param user - The user for which role checking is performed.
   * @param getPermissions - Whether the permissions of each role should also be returned
   * @param knownOrgans - Optional pre-fetched organ memberships for the user.
   * @returns a list of role names.
   */
  public async getRoles(user: User, getPermissions = false, knownOrgans?: User[]): Promise<Role[]> {
    const roles = await Role.find({ where: [{
      assignments: { userId: user.id },
    }, {
      roleUserTypes: { userType: user.type },
    }], relations: { permissions: getPermissions } });

    const organs = knownOrgans ?? await this.getUserOrgans(user);
    // If a user is part of an organ he gains seller rights.
    if (organs.length > 0) {
      const sellerRole = await Role.findOne({
        where: { name: SELLER_ROLE, systemDefault: true },
        relations: { permissions: getPermissions },
      });
      if (sellerRole) {
        roles.push(sellerRole);
      }
    }

    return roles;
  }

  /**
   * Sets (overwrites) all the assigned users of a custom role, as the LDAP role
   * sync does. Only the difference is written, in one transaction, so a request
   * during the sync never sees the role without its users. Deleted users are
   * not assigned. System default roles are left alone: they are bound to user
   * types and organs, not to assignments.
   *
   * Nobody is removed when that would leave no one able to manage roles, see
   * {@link RBACService.findLockout}. The role then keeps its current users until a
   * later call no longer causes a lockout. This is logged, not thrown, so the sync
   * continues with the other roles.
   * @param users - The users being set the role
   * @param roleName - The role to set
   * @param actor - The user or system part that set the role membership, recorded in the audit log.
   * @returns the assignments that were added, or undefined when the role was skipped.
   */
  public async setRoleUsers(users: User[], roleName: string, actor: AuditActor): Promise<AssignedRole[] | undefined> {
    const wanted = new Set(users.filter((u) => u && !u.deleted).map((u) => u.id));

    return new RBACService().inRbacTransaction(async (manager) => {
      const role = await manager.findOne(Role, { where: { name: roleName } });
      if (!role) {
        this.logger.warn('rbac.set_role_users.role_not_found', { roleName });
        return undefined;
      }
      if (role.systemDefault) {
        this.logger.warn('rbac.set_role_users.system_default_role', { roleName });
        return undefined;
      }

      this.logger.trace('rbac.set_role_users', { roleName, count: wanted.size });
      const current = await manager.find(AssignedRole, { where: { roleId: role.id } });
      const currentIds = new Set(current.map((a) => a.userId));

      const toRemove = current.filter((a) => !wanted.has(a.userId)).map((a) => a.userId);
      const toAdd = Array.from(wanted).filter((id) => !currentIds.has(id));

      const audit = new AuditService(manager);
      // Add before removing, so the lockout check counts the new users.
      const added = toAdd.map((userId) => Object.assign(new AssignedRole(), { userId, roleId: role.id }));
      const saved = await manager.save(AssignedRole, added);
      for (const userId of toAdd) {
        await audit.log(actor, {
          action: AuditAction.ROLE_ASSIGN,
          entityType: AuditEntityType.ROLE,
          entityId: role.id,
          changes: { userId },
        });
      }

      if (toRemove.length === 0) return saved;
      const lost = await new RBACService(manager).findLockout({ assignments: { roleId: role.id, userIds: toRemove } });
      if (lost.length > 0) {
        this.logger.warn('rbac.set_role_users.lockout', { roleName, permissions: lost, keptUserIds: toRemove });
        return saved;
      }
      await manager.delete(AssignedRole, { roleId: role.id, userId: In(toRemove) });
      for (const userId of toRemove) {
        await audit.log(actor, {
          action: AuditAction.ROLE_UNASSIGN,
          entityType: AuditEntityType.ROLE,
          entityId: role.id,
          changes: { userId },
        });
      }
      return saved;
    });
  }
}
