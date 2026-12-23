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
import MemberUser from '../../src/entity/user/member-user';
import User, { UserType } from '../../src/entity/user/user';
import LocalAuthenticator from '../../src/entity/authenticator/local-authenticator';
import PinAuthenticator from '../../src/entity/authenticator/pin-authenticator';
import NfcAuthenticator from '../../src/entity/authenticator/nfc-authenticator';
import UserNotificationPreference, { NotificationChannels } from '../../src/entity/notifications/user-notification-preference';
import AuthenticationService from '../../src/service/authentication-service';
import UserService from '../../src/service/user-service';
import UserNotificationPreferenceService from '../../src/service/user-notification-preference-service';
import OrganSettingsStore from '../../src/organ-settings/organ-settings-store';
import { THEME_TIERS, type ThemeTier } from '../../src/entity/organ-setting';
import { NotificationTypes } from '../../src/notifications/notification-types';
import { emitJson, parseIntOption, withBackend, findScenarioActor, findUserByEmail } from './core';

function requireTest(): void {
  if (!Config.get().app.isTest) throw new Error('Wallet fixtures require NODE_ENV=test');
}

async function requireUser(manager: Parameters<typeof findUserByEmail>[0], email: string): Promise<User> {
  const user = await findUserByEmail(manager, email);
  if (!user) throw new Error(`User not found (${email}).`);
  return user;
}

/** `wallet/profile`: GEWIS member number, local account expiry, NFC cards, notification rows and credential checks. */
export function register(program: Command): void {
  program
    .command('profile-member')
    .description('Give a user a GEWIS member number (MemberUser row) and optionally a nickname')
    .requiredOption('--email <email>', 'User email')
    .requiredOption('--member-id <id>', 'GEWIS member number (M-number)')
    .option('--nickname <nickname>', 'Nickname to set through UserService')
    .action(async (opts: { email: string; memberId: string; nickname?: string }) => {
      requireTest();
      const memberId = parseIntOption(opts.memberId, '--member-id');
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const existing = await manager.findOne(MemberUser, { where: { userId: user.id } });
        const row = existing ?? Object.assign(new MemberUser(), { user, userId: user.id });
        row.memberId = memberId;
        await manager.save(row);
        if (opts.nickname !== undefined) await new UserService().updateUser(user.id, { nickname: opts.nickname }, user);
        const updated = await requireUser(manager, opts.email);
        return {
          ok: true,
          user: { id: user.id, email: user.email, type: user.type, nickname: updated.nickname ?? null },
          memberId,
        };
      });
      emitJson(result);
    });

  program
    .command('profile-local')
    .description('Set the expiry date of a local account some days from now')
    .requiredOption('--email <email>', 'User email')
    .requiredOption('--expires-in-days <days>', 'Days from now until the account expires')
    .option('--now <iso>', 'Reference ISO timestamp instead of wall-clock time')
    .action(async (opts: { email: string; expiresInDays: string; now?: string }) => {
      requireTest();
      const days = parseIntOption(opts.expiresInDays, '--expires-in-days');
      const nowMs = opts.now ? new Date(opts.now).getTime() : Date.now();
      if (Number.isNaN(nowMs)) throw new Error(`Invalid --now timestamp: ${opts.now}`);
      const result = await withBackend(async (connection) => {
        const user = await requireUser(connection.manager, opts.email);
        if (user.type !== UserType.LOCAL_USER && user.type !== UserType.LOCAL_ADMIN) {
          throw new Error(`Only local accounts expire; ${opts.email} is ${user.type}.`);
        }
        const expiryDate = new Date(nowMs + days * 24 * 60 * 60 * 1000);
        user.expiryDate = expiryDate;
        await connection.manager.save(user);
        const updated = await requireUser(connection.manager, opts.email);
        return {
          ok: true,
          user: { id: user.id, email: user.email, type: user.type },
          expiryDate: updated.expiryDate ? updated.expiryDate.toISOString() : null,
        };
      });
      emitJson(result);
    });

  program
    .command('profile-nfc')
    .description('Link an NFC card to a user through AuthenticationService')
    .requiredOption('--email <email>', 'User email')
    .requiredOption('--code <code>', 'NFC card UID')
    .action(async (opts: { email: string; code: string }) => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const nfc = await new AuthenticationService(manager).setUserAuthenticationNfc(user, opts.code, NfcAuthenticator, user);
        return { ok: true, user: { id: user.id, email: user.email }, nfcCode: nfc.nfcCode };
      });
      emitJson(result);
    });

  program
    .command('profile-preferences')
    .description('Create every notification preference row of a user through UserNotificationPreferenceService')
    .requiredOption('--email <email>', 'User email')
    .option('--with-hello-world', 'Also enable the HelloWorld type', false)
    .action(async (opts: { email: string; withHelloWorld: boolean }) => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const service = new UserNotificationPreferenceService(manager);
        // Reading through the paginated service creates the missing rows, like the page's first load does.
        await service.getPaginatedUserNotificationPreferences({ userId: user.id }, {});
        if (opts.withHelloWorld) {
          const rows = await service.getUserNotificationPreferences({ userId: user.id });
          const row = rows.find((r) => r.type === NotificationTypes.HelloWorld && r.channel === NotificationChannels.EMAIL);
          if (!row) throw new Error('No HelloWorld preference row exists.');
          await manager.update(UserNotificationPreference, { id: row.id }, { enabled: true });
        }
        const rows = await service.getUserNotificationPreferences({ userId: user.id });
        return {
          ok: true,
          user: { id: user.id, email: user.email },
          preferences: rows.map((r) => ({ type: r.type, channel: r.channel, enabled: r.enabled })),
        };
      });
      emitJson(result);
    });

  program
    .command('profile-organ-theme')
    .description('Set an organ theme and tier through OrganSettingsStore')
    .requiredOption('--organ-name <name>', 'Organ firstName')
    .requiredOption('--theme <theme>', 'Theme key (e.g. grolsch-green) or none to clear')
    .option('--tier <tier>', 'Theme tier: committee or fraternity', 'committee')
    .action(async (opts: { organName: string; theme: string; tier: string }) => {
      requireTest();
      if (!(THEME_TIERS as readonly string[]).includes(opts.tier)) {
        throw new Error(`Invalid --tier "${opts.tier}". Expected one of: ${THEME_TIERS.join(', ')}.`);
      }
      const themeTier = opts.tier as ThemeTier;
      const theme = opts.theme === 'none' ? null : opts.theme;
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const organ = await manager.findOne(User, {
          where: { firstName: opts.organName, type: UserType.ORGAN },
        });
        if (!organ) throw new Error(`Organ not found (${opts.organName}).`);
        const actor = await findScenarioActor(manager);
        const store = new OrganSettingsStore(manager);
        await store.setSettings(organ.id, { theme, themeTier }, actor);
        const settings = await store.getAllSettings(organ.id);
        return {
          ok: true,
          organ: { id: organ.id, firstName: organ.firstName },
          settings: OrganSettingsStore.asOrganSettingsResponse(settings),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-credentials')
    .description('Check a PIN or password against the stored hashes and report the linked NFC card')
    .requiredOption('--email <email>', 'User email')
    .option('--pin <pin>', 'PIN to compare with the stored hash')
    .option('--password <password>', 'Password to compare with the stored hash')
    .action(async (opts: { email: string; pin?: string; password?: string }) => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const authService = new AuthenticationService(manager);
        const out: Record<string, unknown> = { ok: true };
        if (opts.pin !== undefined) {
          const pin = await manager.findOne(PinAuthenticator, { where: { user: { id: user.id } } });
          out.pinMatches = pin ? await authService.compareHash(opts.pin, pin.hash) : false;
        }
        if (opts.password !== undefined) {
          const local = await manager.findOne(LocalAuthenticator, { where: { user: { id: user.id } } });
          out.passwordMatches = local ? await authService.compareHash(opts.password, local.hash) : false;
        }
        const nfc = await manager.findOne(NfcAuthenticator, { where: { user: { id: user.id } } });
        out.hasNfc = nfc !== null;
        out.nfcCode = nfc?.nfcCode ?? null;
        return out;
      });
      emitJson(result);
    });

  program
    .command('inspect-preferences')
    .description('List the notification preference rows of a user (type, channel, enabled)')
    .requiredOption('--email <email>', 'User email')
    .action(async (opts: { email: string }) => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const rows = await new UserNotificationPreferenceService(manager).getUserNotificationPreferences({ userId: user.id });
        return {
          ok: true,
          preferences: rows.map((r) => ({ type: r.type, channel: r.channel, enabled: r.enabled })),
        };
      });
      emitJson(result);
    });
}
