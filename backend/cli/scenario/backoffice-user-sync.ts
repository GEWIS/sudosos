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
import LDAPAuthenticator from '../../src/entity/authenticator/ldap-authenticator';
import MemberUser from '../../src/entity/user/member-user';
import User, { UserType } from '../../src/entity/user/user';
import UserService from '../../src/service/user-service';
import { emitJson, findScenarioActor, findUserByEmail, getUserBalanceCents, withBackend } from './core';

const LDAP_TARGET_TYPES: UserType[] = [UserType.MEMBER, UserType.ORGAN, UserType.INTEGRATION];

function parseUserType(value: string): UserType {
  const type = UserType[value as keyof typeof UserType];
  if (!type || !LDAP_TARGET_TYPES.includes(type)) {
    throw new Error(`Expected one of ${LDAP_TARGET_TYPES.join(', ')} (received "${value}").`);
  }
  return type;
}

function parseUuid(uuid: string): Buffer {
  if (!/^[0-9a-fA-F]{32}$/.test(uuid)) {
    throw new Error('--uuid must be a 32-character hex string.');
  }
  return Buffer.from(uuid, 'hex');
}

/** `backoffice/operations/user-sync`: LDAP bindings and read-only sync target inspection. */
export function register(program: Command): void {
  program
    .command('arrange-sync-ldap-user')
    .description('Create or find a sync target user and bind an LDAPAuthenticator row')
    .requiredOption('--email <email>', 'User email')
    .option('--type <type>', 'UserType (MEMBER, ORGAN, INTEGRATION)', 'ORGAN')
    .requiredOption('--uuid <hex>', 'LDAP objectGUID as 32-character hex string')
    .action(async (opts: { email: string; type: string; uuid: string }) => {
      const requestedType = parseUserType(opts.type);
      const uuid = parseUuid(opts.uuid);
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        let user = await findUserByEmail(manager, opts.email);
        if (!user) {
          const actor = await findScenarioActor(manager);
          const firstName = opts.email.split('@')[0] || 'Sync';
          const created = await new UserService().createUser({
            firstName,
            lastName: requestedType,
            email: opts.email,
            type: requestedType,
            ofAge: true,
            canGoIntoDebt: false,
          }, actor);
          if (!created) {
            throw new Error(`Failed to create user for "${opts.email}".`);
          }
          user = (await new UserService().updateUser(created.id, { active: true }, actor)) ?? created;
        }
        if (!LDAP_TARGET_TYPES.includes(user.type)) {
          throw new Error(`User "${opts.email}" has type ${user.type}, expected one of ${LDAP_TARGET_TYPES.join(', ')}.`);
        }

        const existing = await manager.findOne(LDAPAuthenticator, { where: { userId: user.id } });
        const authenticator = existing ?? Object.assign(new LDAPAuthenticator(), {
          user,
          userId: user.id,
        });
        authenticator.UUID = uuid;
        await manager.save(LDAPAuthenticator, authenticator);

        return { ok: true, userId: user.id, type: user.type };
      });
      emitJson(result);
    });

  program
    .command('inspect-sync-target')
    .description('Inspect a user, MemberUser link, LDAPAuthenticator link and balance without changing state')
    .requiredOption('--email <email>', 'User email')
    .action(async (opts: { email: string }) => {
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await manager.findOne(User, UserService.getOptions({
          email: opts.email,
          allowDeleted: true,
        }));
        if (!user) {
          throw new Error(`User not found (${opts.email}).`);
        }
        const memberRow = await manager.findOne(MemberUser, { where: { userId: user.id } });
        const ldapRow = await manager.findOne(LDAPAuthenticator, { where: { userId: user.id } });
        const balanceCents = await getUserBalanceCents(manager, user.id);
        return {
          ok: true,
          userId: user.id,
          type: user.type,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          active: user.active,
          deleted: user.deleted,
          memberId: memberRow ? memberRow.memberId : null,
          memberLinked: memberRow !== null,
          ldapLinked: ldapRow !== null,
          ldapUuid: ldapRow ? ldapRow.UUID.toString('hex') : null,
          balanceCents,
        };
      });
      emitJson(result);
    });
}
