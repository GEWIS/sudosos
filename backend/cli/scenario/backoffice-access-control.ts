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
import type { Command } from 'commander';
import Config from '../../src/config';
import Role from '../../src/entity/rbac/role';
import Permission from '../../src/entity/rbac/permission';
import AssignedRole from '../../src/entity/rbac/assigned-role';
import type PermissionRule from '../../src/rbac/permission-rule';
import RoleManager from '../../src/rbac/role-manager';
import RBACService from '../../src/service/rbac-service';
import { emitJson, findUserByEmail, withBackend } from './core';

const ACTOR_EMAIL = 'admin@sudosos.nl';
const ACTOR_ROLES = ['Super admin', 'AuthorizedBuyer', 'Buyer', 'User', 'Seller'];

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice access-control fixtures require NODE_ENV=test');
  }
}

function collectOption(value: string, previous: string[]): string[] {
  return [...previous, value];
}

// Same <action>:<relation>:<entity>:<attributes> format as arrange-custom-role in backoffice-shell.ts.
function parsePermissionSpec(spec: string): PermissionRule {
  const parts = spec.split(':');
  if (parts.length !== 4) {
    throw new Error(
      `Invalid --permission "${spec}". Expected <action>:<relation>:<entity>:<attributes>.`,
    );
  }
  const [action, relation, entity, rawAttributes] = parts.map((part) => part.trim());
  const attributes = rawAttributes
    .split(',')
    .map((attr) => attr.trim())
    .filter((attr) => attr.length > 0);
  if (!action || !relation || !entity || attributes.length === 0) {
    throw new Error(
      `Invalid --permission "${spec}". Expected non-empty <action>:<relation>:<entity>:<attributes>.`,
    );
  }
  return { action, relation, entity, attributes };
}

function comparePermissions(a: Permission, b: Permission): number {
  return a.entity.localeCompare(b.entity)
    || a.action.localeCompare(b.action)
    || a.relation.localeCompare(b.relation);
}

export function register(program: Command): void {
  program
    .command('access-role')
    .description('Create a custom Role with optional permissions and nobody assigned')
    .requiredOption('--name <name>', 'Role name')
    .option(
      '--permission <spec>',
      'Repeatable permission in <action>:<relation>:<entity>:<attr1,attr2> format',
      collectOption,
      [],
    )
    .option('--ldap-group <cn>', 'Mark the role as managed by the LDAP sync of this AD group')
    .action(async (opts: { name: string; permission: string[]; ldapGroup?: string }) => {
      requireTest();
      const parsedPermissions = opts.permission.map(parsePermissionSpec);

      const result = await withBackend(async (connection) => {
        const actor = await findUserByEmail(connection.manager, ACTOR_EMAIL);
        if (!actor) throw new Error(`User not found (${ACTOR_EMAIL}).`);
        const rbac = new RBACService();
        const role = await rbac.createRole({ name: opts.name }, actor);
        if (parsedPermissions.length > 0) {
          await rbac.addPermissions(role.id, parsedPermissions, actor, new RoleManager(), ACTOR_ROLES);
        }
        if (opts.ldapGroup !== undefined) {
          await connection.manager.update(Role, role.id, { ldapGroup: opts.ldapGroup });
        }
        return { id: role.id, name: role.name };
      });
      emitJson(result);
    });

  program
    .command('inspect-role')
    .description('Print a Role with its permissions and assigned user ids, or null when no role has that name')
    .requiredOption('--name <name>', 'Role name')
    .action(async (opts: { name: string }) => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const role = await manager.findOne(Role, { where: { name: opts.name } });
        if (!role) return null;

        const permissions = await manager.find(Permission, { where: { roleId: role.id } });
        const assignments = await manager.find(AssignedRole, { where: { roleId: role.id } });

        return {
          id: role.id,
          name: role.name,
          systemDefault: role.systemDefault,
          permissions: [...permissions].sort(comparePermissions).map((permission) => ({
            action: permission.action,
            relation: permission.relation,
            entity: permission.entity,
            attributes: [...permission.attributes].sort(),
          })),
          userIds: assignments.map((assignment) => assignment.userId).sort((a, b) => a - b),
        };
      });
      emitJson(result);
    });
}
