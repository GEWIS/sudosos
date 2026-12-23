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

import { randomBytes } from 'node:crypto';
import type { Command } from 'commander';
import { IsNull, type EntityManager } from 'typeorm';
import Config from '../../src/config';
import User, { UserType } from '../../src/entity/user/user';
import OrganMembership from '../../src/entity/organ/organ-membership';
import Role from '../../src/entity/rbac/role';
import Permission from '../../src/entity/rbac/permission';
import AssignedRole from '../../src/entity/rbac/assigned-role';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import KeyAuthenticator from '../../src/entity/authenticator/key-authenticator';
import PinAuthenticator from '../../src/entity/authenticator/pin-authenticator';
import type PermissionRule from '../../src/rbac/permission-rule';
import RoleManager from '../../src/rbac/role-manager';
import UserService from '../../src/service/user-service';
import AuthenticationService from '../../src/service/authentication-service';
import RBACService from '../../src/service/rbac-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import { emitJson, findUserByEmail, withBackend } from './core';

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice shell fixtures require NODE_ENV=test');
  }
}

async function requireUser(manager: EntityManager, email: string): Promise<User> {
  const user = await findUserByEmail(manager, email);
  if (!user) throw new Error(`User not found (${email}).`);
  return user;
}

function collectOption(value: string, previous: string[]): string[] {
  return [...previous, value];
}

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
  return {
    action,
    relation,
    entity,
    attributes,
  };
}

function organSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || 'organ').slice(0, 50);
}

/** `backoffice/shell`: organ memberships, custom RBAC roles, and POS lesser-token fixtures. */
export function register(program: Command): void {
  program
    .command('arrange-organ-member')
    .description('Create or find an ORGAN account, bind OrganMembership, and optionally soft-delete the organ')
    .requiredOption('--email <email>', 'Member user email')
    .requiredOption('--organ-name <name>', 'Organ firstName')
    .option('--deleted-organ', 'Soft-delete the ORGAN row while preserving OrganMembership', false)
    .action(async (opts: { email: string; organName: string; deletedOrgan: boolean }) => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);

        let organ = await manager.findOne(User, {
          where: { firstName: opts.organName, type: UserType.ORGAN },
        });
        if (!organ) {
          const created = await new UserService().createUser({
            firstName: opts.organName,
            lastName: '',
            email: `${organSlug(opts.organName)}@organ.test`,
            type: UserType.ORGAN,
            ofAge: true,
            canGoIntoDebt: false,
          }, user);
          if (!created) {
            throw new Error(`Failed to create organ "${opts.organName}".`);
          }
          organ = (await new UserService().updateUser(created.id, { active: true }, user)) ?? created;
        } else if (!opts.deletedOrgan && !organ.active && !organ.deleted) {
          organ = (await new UserService().updateUser(organ.id, { active: true }, user)) ?? organ;
        }

        const existingMemberships = await manager.find(OrganMembership, {
          where: { organ: { id: organ.id } },
          relations: { user: true },
        });
        const members = existingMemberships.map((membership) => membership.user);
        if (!members.some((member) => member.id === user.id)) {
          members.push(user);
        }
        await new AuthenticationService(manager).setMemberAuthenticator(members, organ, user);

        if (opts.deletedOrgan) {
          // Mirror LdapSyncService.down (BE-deleted-organ-membership): keep OrganMembership intact.
          organ.deleted = true;
          organ.active = false;
          await manager.save(organ);
        }

        return {
          ok: true,
          userId: user.id,
          organ: {
            id: organ.id,
            firstName: organ.firstName,
            deleted: organ.deleted,
          },
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-custom-role')
    .description('Create or find a Role with optional permissions and assign it to a user without wiping existing assignees')
    .requiredOption('--email <email>', 'User email')
    .requiredOption('--role-name <name>', 'Role name (custom or existing system default role)')
    .option(
      '--permission <spec>',
      'Repeatable permission in <action>:<relation>:<entity>:<attr1,attr2> format',
      collectOption,
      [],
    )
    .action(async (opts: { email: string; roleName: string; permission: string[] }) => {
      requireTest();
      const parsedPermissions = opts.permission.map(parsePermissionSpec);

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);

        let role = await manager.findOne(Role, {
          where: { name: opts.roleName },
          relations: { permissions: true },
        });
        if (!role) {
          role = await new RBACService().createRole({ name: opts.roleName }, user);
        }

        if (parsedPermissions.length > 0) {
          if (role.systemDefault) {
            throw new Error(`Cannot modify permissions of system default role "${role.name}".`);
          }
          const existingKeys = new Set(
            (role.permissions ?? []).map((p) => `${p.entity.toLowerCase()}:${p.action.toLowerCase()}:${p.relation.toLowerCase()}`),
          );
          const missingPermissions = parsedPermissions.filter(
            (p) => !existingKeys.has(`${p.entity.toLowerCase()}:${p.action.toLowerCase()}:${p.relation.toLowerCase()}`),
          );
          if (missingPermissions.length > 0) {
            await new RBACService().addPermissions(
              role.id,
              missingPermissions,
              user,
              new RoleManager(),
              ['Super admin', 'AuthorizedBuyer', 'Buyer', 'User', 'Seller'],
            );
          }
        }

        const existingAssignment = await manager.findOne(AssignedRole, {
          where: { userId: user.id, roleId: role.id },
        });
        if (!existingAssignment) {
          await manager.save(AssignedRole, Object.assign(new AssignedRole(), {
            userId: user.id,
            roleId: role.id,
            user,
            role,
          }));
        }

        const permissionsCount = await manager.count(Permission, {
          where: { roleId: role.id },
        });

        return {
          ok: true,
          userId: user.id,
          role: {
            id: role.id,
            name: role.name,
          },
          permissionsCount,
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-pos-lesser-token')
    .description('Ensure user PIN and a PointOfSale with KeyAuthenticator so tests can mint a real lesser posId token via HTTP')
    .requiredOption('--email <email>', 'User email')
    .option('--pin <pin>', '4-digit POS PIN', '2468')
    .option('--pos-name <name>', 'Point of sale name', 'Shell Test Till')
    .action(async (opts: { email: string; pin: string; posName: string }) => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const authService = new AuthenticationService(manager);

        await authService.setUserAuthenticationHash(user, opts.pin, PinAuthenticator, user);

        const existingRevision = await manager.findOne(PointOfSaleRevision, {
          where: { name: opts.posName, pointOfSale: { deletedAt: IsNull() } },
          order: { revision: 'DESC' },
          relations: { pointOfSale: { user: true } },
        });

        let pos: PointOfSale | null = existingRevision?.pointOfSale ?? null;
        let posName = existingRevision?.name ?? opts.posName;

        if (!pos) {
          const owner = (await manager.findOne(User, {
            ...UserService.getOptions({ allowDeleted: false }),
            where: { type: UserType.ORGAN, deleted: false },
          })) ?? (await manager.findOne(User, {
            ...UserService.getOptions({ allowDeleted: false }),
            where: { type: UserType.LOCAL_ADMIN, deleted: false },
          }));
          if (!owner) {
            throw new Error('No organ or admin user found to own the point of sale; run reset first.');
          }
          const createdRevision = await new PointOfSaleService().createPointOfSale({
            ownerId: owner.id,
            name: opts.posName,
            containers: [],
            useAuthentication: true,
          }, owner);
          if (!createdRevision) {
            throw new Error(`Failed to create point of sale "${opts.posName}".`);
          }
          pos = await manager.findOne(PointOfSale, {
            where: { id: createdRevision.pointOfSaleId },
            relations: { user: true },
          });
          posName = createdRevision.name;
        }

        if (!pos || !pos.user || pos.user.deleted) {
          throw new Error(`Point of sale "${opts.posName}" is missing an active POS user.`);
        }

        const apiKey = randomBytes(32).toString('hex');
        await authService.setUserAuthenticationHash(pos.user, apiKey, KeyAuthenticator, user);

        return {
          ok: true,
          userId: user.id,
          pin: opts.pin,
          posId: pos.id,
          posUserId: pos.user.id,
          posName,
          apiKey,
        };
      });
      emitJson(result);
    });
}
