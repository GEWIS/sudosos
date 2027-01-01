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
 * @module rbac
 */

import RoleResponse from '../controller/response/rbac/role-response';
import PermissionResponse from '../controller/response/rbac/permission-response';
import ActionResponse from '../controller/response/rbac/action-response';
import RelationResponse from '../controller/response/rbac/relation-response';
import Role from '../entity/rbac/role';
import Permission from '../entity/rbac/permission';
import { ActionDefinition, EntityDefinition, PermissionDefinition } from '../rbac/role-definitions';
import PermissionRule from '../rbac/permission-rule';
import { PaginationParameters } from '../helpers/pagination';
import {
  DeepPartial, EntityManager, FindManyOptions, FindOptionsRelations, In, Not, Raw,
} from 'typeorm';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import { CreatePermissionParams, UpdateRoleRequest } from '../controller/request/rbac-request';
import User, { UserType } from '../entity/user/user';
import UserService from './user-service';
import AssignedRole from '../entity/rbac/assigned-role';
import RoleUserType from '../entity/rbac/role-user-type';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import DefaultRoles from '../rbac/default-roles';
import { findUnknownPermissionReason } from '../rbac/permission-vocabulary';
import type RoleManager from '../rbac/role-manager';
import Config from '../config';
import WithManager, { runInTransaction } from '../database/with-manager';
import { RbacError } from '../errors';

/**
 * Longest role name the `role.name` column (varchar(255)) holds.
 */
export const ROLE_NAME_MAX_LENGTH = 255;

/**
 * Starts the name of the private role of each API key. No other role can have such a name, because
 * permission checks match roles by name.
 */
export const API_KEY_ROLE_PREFIX = 'api-key:';

/**
 * Longest value the `permission` columns (varchar(255)) hold. For `attributes`
 * this is the length of the stored JSON array.
 */
export const PERMISSION_FIELD_MAX_LENGTH = 255;

/**
 * The permissions that together let someone manage roles: edit roles and their
 * permissions, and assign roles to users. A change that leaves no custom role
 * granting one of them to anyone is refused, see {@link RBACService.assertNoLockout}.
 */
export const ROLE_MANAGEMENT_PERMISSIONS: ReadonlyArray<Pick<PermissionRule, 'entity' | 'action'>> = [
  { entity: 'Role', action: 'create' },
  { entity: 'Role', action: 'update' },
  { entity: 'Role', action: 'delete' },
  { entity: 'Permission', action: 'create' },
  { entity: 'Permission', action: 'delete' },
  { entity: 'Roles', action: 'create' },
  { entity: 'Roles', action: 'delete' },
];

const lowerCaseKey = (p: Pick<PermissionRule, 'entity' | 'action'>) => `${p.entity}:${p.action}`.toLowerCase();

/**
 * The `entity:action` spelling of each role management permission, by its lower-case key.
 */
const ROLE_MANAGEMENT_KEYS = new Map(
  ROLE_MANAGEMENT_PERMISSIONS.map((p) => [lowerCaseKey(p), `${p.entity}:${p.action}`]),
);

/**
 * What a pending change takes away, for {@link RBACService.assertNoLockout}.
 */
interface LockoutExclusion {
  roleId?: number;
  permission?: Omit<PermissionRule, 'attributes'> & { roleId: number };
  assignments?: { roleId: number; userIds: number[] };
}

interface RoleFilterParameters {
  roleId?: number;

  systemDefault?: boolean;

  returnPermissions?: boolean;
}

export default class RBACService extends WithManager {
  /**
   * Find the permission with the same key (entity, action and relation) as the
   * given one. Attributes are not part of the key: the `permission` table has one
   * row per key, so two rules with the same key but other attributes are the same row.
   * Compared case-insensitively because the composite primary key in MariaDB is
   * case-insensitive.
   */
  public static findPermission(
    permissions: Omit<PermissionRule, 'attributes'>[], toFind: Omit<PermissionRule, 'attributes'>,
  ): Omit<PermissionRule, 'attributes'> | undefined {
    const entity = toFind.entity.toLowerCase();
    const action = toFind.action.toLowerCase();
    const relation = toFind.relation.toLowerCase();
    return permissions.find((p2) => entity === p2.entity.toLowerCase()
      && action === p2.action.toLowerCase()
      && relation === p2.relation.toLowerCase());
  }

  public static asPermissionResponse(permissions: Permission[]): PermissionResponse[] {
    // entity -> action -> relation -> attributes
    const entities = new Map<string, Map<string, Map<string, Set<string>>>>();
    for (const { entity, action, relation, attributes } of permissions) {
      const actions = entities.get(entity) ?? new Map<string, Map<string, Set<string>>>();
      entities.set(entity, actions);
      const relations = actions.get(action) ?? new Map<string, Set<string>>();
      actions.set(action, relations);
      const merged = relations.get(relation) ?? new Set<string>();
      relations.set(relation, merged);
      attributes.forEach((attribute) => merged.add(attribute));
    }

    return Array.from(entities, ([entity, actions]): PermissionResponse => ({
      entity,
      actions: Array.from(actions, ([action, relations]): ActionResponse => ({
        action,
        relations: Array.from(relations, ([relation, attributes]): RelationResponse => ({
          relation,
          attributes: Array.from(attributes),
        })),
      })),
    }));
  }

  /**
   * Maps a role to its API response. The permissions are converted only when
   * they are loaded on the role.
   */
  public static asRoleResponse(role: Role): RoleResponse {
    const { ldap } = Config.get();
    const roleSyncConfigured = ldap.enabled && Boolean(ldap.roleFilter);
    return {
      id: role.id,
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
      version: role.version,
      name: role.name,
      systemDefault: role.systemDefault,
      userTypes: role.userTypes ?? [],
      // The marker blocks manual assignment, so a stale one must not show once
      // the role sync is no longer configured.
      ldapGroup: roleSyncConfigured ? role.ldapGroup ?? null : null,
      permissions: role.permissions ? this.asPermissionResponse(role.permissions) : undefined,
    };
  }

  /**
   * Convert a human-readable permission definition to a list of
   * database permission rules
   */
  public static definitionToRules(def: PermissionDefinition): PermissionRule[] {
    const permissions: PermissionRule[] = [];
    Object.keys(def).forEach(entity => {
      Object.keys(def[entity]).forEach((action) => {
        Object.keys(def[entity][action]).forEach((relation) => {
          const attributes = Array.from(def[entity][action][relation]);
          permissions.push({ entity, action, relation, attributes });
        });
      });
    });
    return permissions;
  }

  /**
   * Convert a list of database permission rules to a human-readable
   * permissions object
   */
  public static rulesToDefinition(rules: PermissionRule[]): PermissionDefinition {
    return rules.reduce((permDef: PermissionDefinition, permission1, i1, rolePermissions) => {
      if (permDef[permission1.entity]) return permDef;

      permDef[permission1.entity] = rolePermissions
        .filter((p) => p.entity === permission1.entity)
        .reduce((entDef: EntityDefinition, permission2, i2, entityPermissions) => {
          if (entDef[permission2.entity]) return entDef;

          entDef[permission2.action] = entityPermissions
            .filter((p) => p.action === permission2.action)
            .reduce((actDef: ActionDefinition, permission3) => {
              if (actDef[permission3.relation]) return;

              actDef[permission3.relation] = new Set(permission3.attributes);
              return actDef;

            }, {});
          return entDef;

        }, {});
      return permDef;
    }, {});
  }

  /**
   * Get a tuple with a list of all roles and the total number of
   * roles matching the parameters, without the private roles of API keys
   * @param params - filter parameters (e.g. `roleId`, `returnPermissions`).
   * @param pagination - pagination options (`take`, `skip`).
   */
  public async getRoles(params: RoleFilterParameters = {}, { take, skip }: PaginationParameters = {}): Promise<[Role[], number]> {
    const options = RBACService.getOptions(params);
    return this.manager.findAndCount(Role, { ...options, take, skip });
  }

  public async getRolesByIds(ids: number[]): Promise<Role[]> {
    if (ids.length === 0) return [];
    return this.manager.find(Role, { where: { id: In(ids), apiKey: false } });
  }

  /**
   * Gets all users which are assigned to a certain role.
   * Pages over the users themselves (not the role assignments), so deleted and
   * point of sale users are filtered out before paging and are not counted.
   * Users are ordered like UserService.getUsers (by id, descending).
   * @param roleId - id of the role to list users for.
   * @param pagination - pagination options (`take`, `skip`).
   */
  public async getRoleUsers(roleId: number, { take, skip }: PaginationParameters = {}): Promise<[User[], number]> {
    return new UserService(this.manager).getUsers({ assignedRoleIds: [roleId] }, { take, skip });
  }

  private static sqliteTransactionQueue: Promise<void> = Promise.resolve();

  /**
   * Run an RBAC write in a transaction. Outside SQLite, every role row is locked
   * first, so concurrent RBAC writes run one after the other and the checks in
   * the write (unique name, lockout) see the result of the write before it. The
   * lock is the first statement, so the transaction's snapshot starts after it.
   * On SQLite, writes are serialized in-process because SQLite uses a single
   * connection and does not support row locks or overlapping transactions.
   * Joins the transaction of the service's manager if there is one.
   */
  public async inRbacTransaction<T>(fn: (manager: EntityManager) => Promise<T>): Promise<T> {
    if (Config.get().database.isSqlite) {
      const previous = RBACService.sqliteTransactionQueue;
      let release!: () => void;
      RBACService.sqliteTransactionQueue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        return await runInTransaction(this.manager, fn);
      } finally {
        release();
      }
    }
    return runInTransaction(this.manager, async (manager) => {
      await manager.createQueryBuilder(Role, 'role').setLock('pessimistic_write').getMany();
      return fn(manager);
    });
  }

  private async findCustomRole(
    roleId: number, systemDefaultMessage: string, withPermissions = false,
  ): Promise<Role> {
    const role = await this.manager.findOne(Role, { where: { id: roleId, apiKey: false }, relations: { permissions: withPermissions } });
    if (!role) throw new RbacError('ROLE_NOT_FOUND', 'Role not found.');
    if (role.systemDefault) throw new RbacError('SYSTEM_DEFAULT_ROLE', systemDefaultMessage);
    return role;
  }

  /**
   * Check a role name and return it trimmed.
   * @param rawName - the name as the client sent it.
   * @param excludeRoleId - the role being renamed, which may keep its own name.
   * @throws RbacError when the name is empty, too long, taken or reserved.
   */
  public async validateRoleName(rawName: unknown, excludeRoleId?: number): Promise<string> {
    if (typeof rawName !== 'string' || rawName.trim().length === 0) {
      throw new RbacError('INVALID_ROLE_NAME', 'Role name must be a non-empty string.');
    }
    const name = rawName.trim();
    if (name.length > ROLE_NAME_MAX_LENGTH) {
      throw new RbacError('INVALID_ROLE_NAME', `Role name must be at most ${ROLE_NAME_MAX_LENGTH} characters.`);
    }

    const lower = name.toLowerCase();
    if (DefaultRoles.definitions.some((d) => d.name.toLowerCase() === lower)) {
      throw new RbacError('RESERVED_ROLE_NAME', `Role name "${name}" is reserved for a system default role.`);
    }
    if (lower.startsWith(API_KEY_ROLE_PREFIX)) {
      throw new RbacError('RESERVED_ROLE_NAME', `Role names that start with "${API_KEY_ROLE_PREFIX}" are reserved for API keys.`);
    }

    // The unique index on role.name is case-insensitive in MariaDB, so compare the same way.
    const existing = await this.manager.findOne(Role, {
      where: { name: Raw((alias) => `LOWER(${alias}) = :lower`, { lower }) },
    });
    if (existing && existing.id !== excludeRoleId) {
      throw new RbacError('DUPLICATE_ROLE_NAME', `Role with name "${name}" already exists.`);
    }
    return name;
  }

  /**
   * Check permissions to add to a role.
   * @param params - the permissions as the client sent them.
   * @param existing - the permissions the role already has.
   * @throws RbacError when a permission is malformed, does not fit its columns,
   * has the key (entity, action, relation) of an existing permission or of
   * another permission in the request, or is outside the permission vocabulary.
   */
  public static validatePermissions(params: CreatePermissionParams[], existing: Permission[]): void {
    if (!Array.isArray(params)) {
      throw new RbacError('INVALID_PERMISSION', 'Permissions must be a list.');
    }

    const isKeyPart = (v: unknown) => typeof v === 'string' && v.length > 0
      && v === v.trim() && v.length <= PERMISSION_FIELD_MAX_LENGTH;

    params.forEach((p) => {
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        throw new RbacError('INVALID_PERMISSION', `Permission must be an object: ${JSON.stringify(p)}`);
      }
      if (!isKeyPart(p.entity) || !isKeyPart(p.action) || !isKeyPart(p.relation)) {
        throw new RbacError('INVALID_PERMISSION', `Entity, action and relation must be non-empty strings without surrounding whitespace of at most ${PERMISSION_FIELD_MAX_LENGTH} characters: ${JSON.stringify(p)}`);
      }
      if (!Array.isArray(p.attributes) || p.attributes.length === 0
        || p.attributes.some((a) => typeof a !== 'string' || a.trim().length === 0)) {
        throw new RbacError('INVALID_PERMISSION', `Attributes must be a non-empty list of non-empty strings: ${JSON.stringify(p)}`);
      }
      if (JSON.stringify(p.attributes).length > PERMISSION_FIELD_MAX_LENGTH) {
        throw new RbacError('INVALID_PERMISSION', `Attributes must be at most ${PERMISSION_FIELD_MAX_LENGTH} characters when stored: ${JSON.stringify(p)}`);
      }
    });

    const duplicates = params.filter((p, index) => RBACService.findPermission(existing, p)
      || RBACService.findPermission(params.filter((_, i) => i !== index), p));
    if (duplicates.length > 0) {
      throw new RbacError('DUPLICATE_PERMISSIONS', `The following permissions are duplicates. Another permission with the same entity, action and relation either already exists on the role or is in the request body: ${JSON.stringify(duplicates)}`);
    }

    for (const permission of params) {
      const unknownPermissionReason = findUnknownPermissionReason(permission);
      if (unknownPermissionReason) {
        throw new RbacError('UNKNOWN_PERMISSION', unknownPermissionReason);
      }
    }
  }

  /**
   * The role management permissions (as `entity:action`) that at least one custom
   * role grants, with `*` on relation `all`, to at least one holder: a user type
   * linked to the role, or a non-deleted user holding an assignment who can still
   * authenticate. Only deleted users and inactive `LOCAL_ADMIN`s lose their roles.
   * @param exclude - what to leave out, to see the coverage after a change.
   */
  private async roleManagementCoverage(exclude: LockoutExclusion = {}): Promise<Set<string>> {
    const { manager } = this;
    const isExcludedPermission = (p: Permission) => p.roleId === exclude.roleId
      || (exclude.permission !== undefined && p.roleId === exclude.permission.roleId
        && RBACService.findPermission([p], exclude.permission) !== undefined);
    const isExcludedAssignment = (a: AssignedRole) => exclude.assignments !== undefined
      && a.roleId === exclude.assignments.roleId
      && exclude.assignments.userIds.includes(a.userId);

    const permissions = (await manager.find(Permission, {
      where: { role: { systemDefault: false } },
    })).filter((p) => ROLE_MANAGEMENT_KEYS.has(lowerCaseKey(p))
      && p.relation.toLowerCase() === 'all'
      && p.attributes.includes('*')
      && !isExcludedPermission(p));
    if (permissions.length === 0) return new Set();

    const roleIds = Array.from(new Set(permissions.map((p) => p.roleId)));
    const [userTypes, assignments] = await Promise.all([
      manager.find(RoleUserType, { where: { roleId: In(roleIds) } }),
      manager.find(AssignedRole, {
        where: [
          { roleId: In(roleIds), user: { deleted: false, active: true } },
          { roleId: In(roleIds), user: { deleted: false, type: Not(UserType.LOCAL_ADMIN) } },
        ],
      }),
    ]);
    const heldRoleIds = new Set<number>([
      ...userTypes.map((t) => t.roleId),
      ...assignments.filter((a) => !isExcludedAssignment(a)).map((a) => a.roleId),
    ]);

    return new Set(permissions
      .filter((p) => heldRoleIds.has(p.roleId))
      .map((p) => ROLE_MANAGEMENT_KEYS.get(lowerCaseKey(p)) as string));
  }

  /**
   * The role management permissions (as `entity:action`) that a change would take
   * away from everyone. A role management permission that some custom role grants to
   * someone before the change must still be granted to someone afterwards.
   * Permissions nobody had before the change are not required, so an existing gap
   * never blocks a change. The system default roles do not count: they cannot be
   * edited, and only local admins hold Super admin.
   * @param exclude - what the change takes away.
   */
  public async findLockout(exclude: LockoutExclusion): Promise<string[]> {
    const [before, after] = await Promise.all([
      this.roleManagementCoverage(),
      this.roleManagementCoverage(exclude),
    ]);
    return Array.from(before).filter((p) => !after.has(p));
  }

  /**
   * Refuse a change that would leave nobody able to manage roles, see
   * {@link RBACService.findLockout}.
   * @throws RbacError with code `ROLE_MANAGEMENT_LOCKOUT`.
   */
  public async assertNoLockout(exclude: LockoutExclusion): Promise<void> {
    const lost = await this.findLockout(exclude);
    if (lost.length > 0) {
      throw new RbacError('ROLE_MANAGEMENT_LOCKOUT', `This change would leave no custom role granting ${lost.join(', ')} to anyone.`);
    }
  }

  /**
   * The permissions of a role or permission list that the given actor roles do
   * not have themselves. Only someone who already has every permission may
   * assign a role or add permissions to a role, so RBAC writes never grant
   * more than the actor holds.
   * @param roleManager - the role manager to check permissions with.
   * @param actorRoles - the role names of the acting user.
   * @param target - the role (with its permissions) or list of permission rules to check.
   */
  public async permissionsBeyond<T extends PermissionRule>(
    roleManager: RoleManager, actorRoles: string[], target: T[],
  ): Promise<T[]>;
  public async permissionsBeyond(
    roleManager: RoleManager, actorRoles: string[], target: Role,
  ): Promise<Permission[]>;
  public async permissionsBeyond(
    roleManager: RoleManager,
    actorRoles: string[],
    target: Role | PermissionRule[],
  ): Promise<PermissionRule[]> {
    const permissions = Array.isArray(target)
      ? target
      : target.permissions ?? await this.manager.find(Permission, { where: { roleId: target.id } });
    const allowed = await Promise.all(permissions.map((p) => roleManager.can(
      actorRoles, p.action, p.relation, p.entity, p.attributes, this.manager,
    )));
    return permissions.filter((_, i) => !allowed[i]);
  }

  /**
   * Create a new role.
   * @param params - the role to create.
   * @param actor - the user creating the role, for the audit log.
   * @throws RbacError when the name is invalid, taken or reserved.
   */
  public async createRole(params: UpdateRoleRequest, actor: User): Promise<Role> {
    return this.inRbacTransaction(async (manager) => {
      const rbac = new RBACService(manager);
      const name = await rbac.validateRoleName(params.name);
      const role = await manager.save(Role, { name, permissions: [] });
      await new AuditService(manager).log(actor, {
        action: AuditAction.ROLE_CREATE,
        entityType: AuditEntityType.ROLE,
        entityId: role.id,
        changes: { name },
      });
      return role;
    });
  }

  /**
   * Rename an existing custom role.
   * @param roleId - the role to rename.
   * @param params - the new name.
   * @param actor - the user renaming the role, for the audit log.
   * @throws RbacError when the role does not exist, is a system default role,
   * or the name is invalid, taken or reserved.
   */
  public async updateRole(roleId: number, params: UpdateRoleRequest, actor: User): Promise<Role> {
    await this.inRbacTransaction(async (manager) => {
      const rbac = new RBACService(manager);
      const role = await rbac.findCustomRole(roleId, 'Cannot update system default role.');
      const name = await rbac.validateRoleName(params.name, roleId);
      const changes = AuditService.diff({ name: role.name }, { name });
      // The LDAP sync matches role names ignoring case, so only another name drops the group.
      if (role.name.toLowerCase() !== name.toLowerCase()) {
        role.ldapGroup = null;
      }
      role.name = name;
      await manager.save(role);
      await new AuditService(manager).log(actor, {
        action: AuditAction.ROLE_UPDATE,
        entityType: AuditEntityType.ROLE,
        entityId: roleId,
        changes,
      });
    });

    const [[r]] = await this.getRoles({ roleId, returnPermissions: true });
    return r;
  }

  /**
   * Remove an existing custom role.
   * @param roleId - the role to remove.
   * @param actor - the user removing the role, for the audit log.
   * @throws RbacError when the role does not exist, is a system default role,
   * or is the last custom role that lets someone manage roles.
   */
  public async removeRole(roleId: number, actor: User): Promise<void> {
    await this.inRbacTransaction(async (manager) => {
      const rbac = new RBACService(manager);
      const role = await rbac.findCustomRole(roleId, 'Cannot delete system default role.', true);
      await rbac.assertNoLockout({ roleId });
      await manager.remove(role);
      await new AuditService(manager).log(actor, {
        action: AuditAction.ROLE_DELETE,
        entityType: AuditEntityType.ROLE,
        entityId: roleId,
        changes: {
          name: role.name,
          permissions: role.permissions.map(({ entity, action, relation, attributes }) => ({
            entity, action, relation, attributes,
          })),
        },
      });
    });
  }

  /**
   * Add permissions to a custom role. Never changes an existing permission: a
   * permission with the key (entity, action, relation) of an existing one is refused.
   * Only permissions the actor already holds may be added.
   * @param roleId - the role to add the permissions to.
   * @param permissions - the permissions to add.
   * @param actor - the user adding the permissions, for the audit log.
   * @param roleManager - the role manager to check permissions with.
   * @param actorRoles - the role names of the user adding the permissions.
   * @throws RbacError when the role does not exist, is a system default role,
   * a permission is invalid or a duplicate, or a permission exceeds what the actor holds.
   */
  public async addPermissions(
    roleId: number,
    permissions: CreatePermissionParams[],
    actor: User,
    roleManager: RoleManager,
    actorRoles: string[],
  ): Promise<Permission[]> {
    return this.inRbacTransaction(async (manager) => {
      const rbac = new RBACService(manager);
      const role = await rbac.findCustomRole(roleId, 'Cannot add permission to system default role.', true);
      RBACService.validatePermissions(permissions, role.permissions);
      if (permissions.length === 0) return [];

      const beyond = await rbac.permissionsBeyond(roleManager, actorRoles, permissions);
      if (beyond.length > 0) {
        const missing = beyond.map((p) => `${p.action}:${p.relation}:${p.entity}`).join(', ');
        throw new RbacError('ROLE_ESCALATION', `Cannot add permissions you do not have: ${missing}.`);
      }

      const rows = permissions.map(({ entity, action, relation, attributes }): DeepPartial<Permission> => ({
        roleId, entity, action, relation, attributes,
      }));
      const auditPermissions = permissions.map(({ entity, action, relation, attributes }) => ({
        entity, action, relation, attributes,
      }));
      // Insert, not save: save would update a row with the same primary key.
      await manager.insert(Permission, rows);
      await new AuditService(manager).log(actor, {
        action: AuditAction.ROLE_ADD_PERMISSIONS,
        entityType: AuditEntityType.ROLE,
        entityId: roleId,
        changes: { permissions: auditPermissions },
      });
      return manager.find(Permission, {
        where: permissions.map(({ entity, action, relation }) => ({ roleId, entity, action, relation })),
      });
    });
  }

  /**
   * Remove a permission from a custom role.
   * @param roleId - the role to remove the permission from.
   * @param permissionRule - the key of the permission to remove.
   * @param actor - the user removing the permission, for the audit log.
   * @throws RbacError when the role or permission does not exist, the role is a
   * system default role, or the permission is the last grant that lets someone
   * manage roles.
   */
  public async removePermission(
    roleId: number, permissionRule: Omit<PermissionRule, 'attributes'>, actor: User,
  ): Promise<void> {
    await this.inRbacTransaction(async (manager) => {
      const rbac = new RBACService(manager);
      await rbac.findCustomRole(roleId, 'Cannot delete permission from system default role.');
      const { entity, action, relation } = permissionRule;
      const match = await manager.findOne(Permission, { where: { roleId, entity, action, relation } });
      if (!match) throw new RbacError('PERMISSION_NOT_FOUND', 'Permission not found.');

      await rbac.assertNoLockout({
        permission: {
          roleId: match.roleId,
          entity: match.entity,
          action: match.action,
          relation: match.relation,
        },
      });
      await manager.remove(match);
      await new AuditService(manager).log(actor, {
        action: AuditAction.ROLE_DELETE_PERMISSION,
        entityType: AuditEntityType.ROLE,
        entityId: roleId,
        changes: {
          permission: {
            entity: match.entity,
            action: match.action,
            relation: match.relation,
            attributes: match.attributes,
          },
        },
      });
    });
  }

  /**
   * Look up the user and role, verify the role is custom and within the actor's
   * permissions, and assign it inside one locked RBAC transaction so concurrent
   * permission or role edits cannot race past the escalation check.
   * @param userId - the user who gets the role; point of sale users are allowed.
   * @param roleId - the role to assign, which must be a custom role.
   * @param actor - the user assigning the role, for the audit log.
   * @param roleManager - the role manager to check permissions with.
   * @param actorRoles - the role names of the user assigning the role.
   * @throws RbacError with code `USER_NOT_FOUND`, `ROLE_NOT_FOUND`,
   * `SYSTEM_DEFAULT_ROLE` or `ROLE_ESCALATION`.
   */
  public async assignRoleToUser(
    userId: number,
    roleId: number,
    actor: User,
    roleManager: RoleManager,
    actorRoles: string[],
  ): Promise<void> {
    await this.inRbacTransaction(async (manager) => {
      const rbac = new RBACService(manager);
      const user = await manager.findOne(User, UserService.getOptions({ id: userId, allowPos: true }));
      if (!user) throw new RbacError('USER_NOT_FOUND', 'User not found.');

      const role = await rbac.findCustomRole(roleId, 'Cannot assign system default role.', true);

      const beyond = await rbac.permissionsBeyond(roleManager, actorRoles, role);
      if (beyond.length > 0) {
        const missing = beyond.map((p) => `${p.action}:${p.relation}:${p.entity}`).join(', ');
        throw new RbacError('ROLE_ESCALATION', `Cannot assign a role with permissions you do not have: ${missing}.`);
      }

      if (await manager.exists(AssignedRole, { where: { userId: user.id, roleId: role.id } })) return;
      await manager.createQueryBuilder()
        .insert()
        .into(AssignedRole)
        .values({ userId: user.id, roleId: role.id })
        .orIgnore()
        .updateEntity(false)
        .execute();
      await new AuditService(manager).log(actor, {
        action: AuditAction.ROLE_ASSIGN,
        entityType: AuditEntityType.ROLE,
        entityId: role.id,
        changes: { userId: user.id },
      });
    });
  }

  /**
   * Look up the user (including deleted users so leftover assignments can be
   * cleaned up) and role, check for lockout, and remove the assignment inside
   * one locked RBAC transaction.
   * @param userId - the id of the user to remove the role from.
   * @param roleId - the id of the role to remove.
   * @param actor - the user removing the role, for the audit log.
   * @throws RbacError with code `USER_NOT_FOUND`, `ROLE_NOT_FOUND`,
   * `SYSTEM_DEFAULT_ROLE` or `ROLE_MANAGEMENT_LOCKOUT`.
   */
  public async unassignRoleFromUser(userId: number, roleId: number, actor: User): Promise<void> {
    await this.inRbacTransaction(async (manager) => {
      const rbac = new RBACService(manager);
      const user = await manager.findOne(User, UserService.getOptions({ id: userId, allowDeleted: true, allowPos: true }));
      if (!user) throw new RbacError('USER_NOT_FOUND', 'User not found.');
      const role = await rbac.findCustomRole(roleId, 'Cannot unassign system default role.');
      const assignment = await manager.findOne(AssignedRole, { where: { userId: user.id, roleId: role.id } });
      if (!assignment) return;
      await rbac.assertNoLockout({ assignments: { roleId: role.id, userIds: [user.id] } });
      await manager.delete(AssignedRole, { userId: user.id, roleId: role.id });
      await new AuditService(manager).log(actor, {
        action: AuditAction.ROLE_UNASSIGN,
        entityType: AuditEntityType.ROLE,
        entityId: role.id,
        changes: { userId: user.id },
      });
    });
  }

  public static getOptions(params: RoleFilterParameters): FindManyOptions<Role> {
    const filterMapping: FilterMapping = {
      roleId: 'id',
      systemDefault: 'systemDefault',
    };

    const relations: FindOptionsRelations<Role> = {
      permissions: params.returnPermissions,
    };

    return {
      where: {
        ...QueryFilter.createFilterWhereClause(filterMapping, params),
        apiKey: false,
      },
      relations,
    };
  }
}
