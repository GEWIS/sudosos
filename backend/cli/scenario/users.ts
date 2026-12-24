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
import dinero from 'dinero.js';
import Config from '../../src/config';
import User, { UserType } from '../../src/entity/user/user';
import LocalAuthenticator from '../../src/entity/authenticator/local-authenticator';
import PinAuthenticator from '../../src/entity/authenticator/pin-authenticator';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import AuthenticationService from '../../src/service/authentication-service';
import TransferService from '../../src/service/transfer-service';
import BalanceService from '../../src/service/balance-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import Balance from '../../src/entity/transactions/balance';
import Permission from '../../src/entity/rbac/permission';
import Role from '../../src/entity/rbac/role';
import DebtorService from '../../src/service/debtor-service';
import RBACService from '../../src/service/rbac-service';
import RoleManager from '../../src/rbac/role-manager';
import { emitJson, parseIntOption, patchUser, withBackend, findScenarioActor, findUserByEmail, getUserBalanceCents } from './core';

/** Users, balances and account state. */
export function register(program: Command): void {
  program
    .command('arrange-user')
    .description('Create or update a user through services with an exact starting balance (cents)')
    .requiredOption('--email <email>', 'User email address')
    .option('--first-name <name>', 'First name', 'Scenario')
    .option('--last-name <name>', 'Last name', 'User')
    .option('--type <type>', 'UserType (LOCAL_USER, LOCAL_ADMIN, MEMBER, INVOICE)', 'LOCAL_USER')
    .option('--password <password>', 'Local account password', 'scenario123')
    .option('--pin <pin>', '4-digit POS PIN', '2468')
    .option('--balance <cents>', 'Exact target balance in integer cents (can be negative)')
    .option('--can-go-into-debt', 'Allow user to go into debt', false)
    .option('--skip-tos', 'Leave Terms of Service unaccepted', false)
    .option('--test-login', 'Test DB only: enable synthetic local authentication for access probes')
    .option('--test-grant <resource>', 'Single own activity grant and own-only deposit permission')
    .option('--with-fine', 'Apply a fine before adjusting to the target and mark the inactivity warning')
    .option('--inactive', 'Leave the user inactive (active: false), like an alumnus', false)
    .action(async (opts: {
      email: string;
      firstName: string;
      lastName: string;
      type: string;
      password: string;
      pin: string;
      balance?: string;
      canGoIntoDebt: boolean;
      skipTos: boolean;
      inactive: boolean;
      withFine: boolean;
      testLogin: boolean;
      testGrant?: string;
    }) => {
      if ((opts.testLogin || opts.testGrant || opts.withFine) && !Config.get().app.isTest) {
        throw new Error('Wallet fixtures require NODE_ENV=test');
      }
      const userType = UserType[opts.type as keyof typeof UserType];
      if (!userType) {
        throw new Error(`Invalid --type "${opts.type}".`);
      }

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const existing = await findUserByEmail(manager, opts.email);

        const actor = await findScenarioActor(manager);
        let user = existing ?? undefined;
        if (!user) {
          user = await new UserService().createUser({
            firstName: opts.firstName,
            lastName: opts.lastName,
            email: opts.email,
            type: userType,
            ofAge: true,
            canGoIntoDebt: opts.canGoIntoDebt,
          }, actor);
        }
        if (!user) {
          throw new Error(`Failed to arrange user for email "${opts.email}".`);
        }
        // createUser leaves users inactive; real members are active unless --inactive.
        user = await patchUser(connection.manager, user.id, { active: !opts.inactive }, actor);

        if (opts.testGrant) {
          // INTEGRATION has no default grants. Exercise the real controller policy, not a simulated session.
          if (userType !== UserType.INTEGRATION || !['Transfer', 'Transaction'].includes(opts.testGrant)) {
            throw new Error('Expected an integration fixture and one activity resource');
          }
          const roleName = `Only ${opts.testGrant}`;
          let role = await manager.findOne(Role, { where: { name: roleName } });
          if (!role) {
            role = await new RBACService().createRole({ name: roleName }, user);
            await new RBACService().addPermissions(
              role.id,
              [{ entity: opts.testGrant, action: 'get', relation: 'own', attributes: ['*'] }],
              user,
              new RoleManager(),
              ['Super admin', 'AuthorizedBuyer'],
            );
            // Insert the non-vocabulary `StripeDeposit/create/own` row directly so the test
            // still proves runtime controller checks reject legacy own-scoped deposit grants.
            await manager.save(Permission, {
              role,
              roleId: role.id,
              entity: 'StripeDeposit',
              action: 'create',
              relation: 'own',
              attributes: ['*'],
            });
          }
          await new RoleManager().setRoleUsers([user], role.name, actor);
        }
        const authService = new AuthenticationService(manager);
        if (opts.testLogin || userType === UserType.LOCAL_USER || userType === UserType.LOCAL_ADMIN) {
          await authService.setUserAuthenticationHash(user, opts.password, LocalAuthenticator, actor);
        }
        if (opts.pin) {
          await authService.setUserAuthenticationHash(user, opts.pin, PinAuthenticator, actor);
        }

        if (!opts.skipTos && user.tosRequired) {
          const currentVersion = await TermsOfServiceService.getCurrentVersion();
          const tosResult = await new UserService().acceptToS(user.id, {
            version: currentVersion,
            extensiveDataProcessing: true,
          });
          if (tosResult !== AcceptTosResult.SUCCESS && tosResult !== AcceptTosResult.ALREADY_ACCEPTED) {
            throw new Error(`Failed to accept ToS for user ${user.id}: ${tosResult}`);
          }
        }

        if (opts.withFine) {
          await new TransferService(manager).createTransfer({
            fromId: user.id, toId: undefined, amount: dinero({ amount: 700 }).toObject(), description: 'Scenario debt',
          });
          await new DebtorService(manager).handOutFines({ referenceDate: new Date(), userIds: [user.id] }, user);
        }
        if (opts.balance !== undefined) {
          const targetCents = parseIntOption(opts.balance, '--balance');
          const currentCents = await getUserBalanceCents(manager, user.id);
          const deltaCents = targetCents - currentCents;
          if (deltaCents !== 0) {
            const transferService = new TransferService(manager);
            await transferService.createTransfer({
              fromId: deltaCents < 0 ? user.id : undefined,
              toId: deltaCents > 0 ? user.id : undefined,
              amount: dinero({ amount: Math.abs(deltaCents) }).toObject(),
              description: `Scenario balance adjustment (${targetCents}c)`,
            });
            await new BalanceService(manager).updateBalances({ ids: [user.id] });
          }
        }

        if (opts.withFine) {
          await manager.update(User, user.id, { inactiveNotificationSentAt: new Date(Date.now() - 1000) });
        }
        const balanceCents = await getUserBalanceCents(manager, user.id);
        return {
          ok: true,
          user: {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            type: user.type,
            active: user.active,
          },
          credentials: {
            email: user.email,
            password: opts.password,
            pin: opts.pin,
          },
          balanceCents,
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-user')
    .description('Inspect a user and their current balance through services')
    .option('--id <userId>', 'User ID')
    .option('--email <email>', 'User email')
    .action(async (opts: { id?: string; email?: string }) => {
      if (!opts.id && !opts.email) {
        throw new Error('Provide either --id or --email.');
      }

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = opts.id
          ? await manager.findOneBy(User, { id: parseIntOption(opts.id, '--id') })
          : await findUserByEmail(manager, opts.email ?? '');
        if (!user) {
          throw new Error(`User not found (${opts.id ?? opts.email}).`);
        }

        const balanceCents = await getUserBalanceCents(manager, user.id);
        const cachedRow = await manager.findOne(Balance, { where: { userId: user.id } });
        return {
          ok: true,
          user: {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            type: user.type,
            active: user.active,
            deleted: user.deleted,
            extensiveDataProcessing: user.extensiveDataProcessing,
            lastSeen: user.lastSeen ? user.lastSeen.toISOString() : null,
            tosStatus: await new TermsOfServiceService().getUserTosStatus(user),
          },
          balanceCents,
          cachedBalanceCents: cachedRow ? cachedRow.amount.getAmount() : null,
        };
      });
      emitJson(result);
    });

  program
    .command('update-user')
    .description('Change a user\'s name through UserService, as an admin edit would')
    .requiredOption('--email <email>', 'User email')
    .option('--first-name <firstName>', 'New first name')
    .option('--last-name <lastName>', 'New last name')
    .action(async (opts: { email: string; firstName?: string; lastName?: string }) => {
      const result = await withBackend(async (connection) => {
        const user = await findUserByEmail(connection.manager, opts.email);
        if (!user) throw new Error(`User not found (${opts.email}).`);
        const actor = await findScenarioActor(connection.manager);
        const updated = await patchUser(connection.manager, user.id, {
          ...(opts.firstName !== undefined ? { firstName: opts.firstName } : {}),
          ...(opts.lastName !== undefined ? { lastName: opts.lastName } : {}),
        }, actor);
        return { ok: true, user: { id: user.id, firstName: updated.firstName, lastName: updated.lastName } };
      });
      emitJson(result);
    });

  program
    .command('delete-user')
    .description('Soft-delete a user through UserService. Their tokens stop working at once.')
    .requiredOption('--email <email>', 'User email')
    .action(async (opts: { email: string }) => {
      const result = await withBackend(async (connection) => {
        const user = await findUserByEmail(connection.manager, opts.email);
        if (!user) throw new Error(`User not found (${opts.email}).`);
        const actor = await findScenarioActor(connection.manager);
        const closed = await new UserService().closeUser(user.id, actor, true);
        return { ok: true, user: { id: user.id, deleted: closed?.deleted ?? false } };
      });
      emitJson(result);
    });
}
