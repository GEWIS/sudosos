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
import ServerSettingsStore from '../../src/server-settings/server-settings-store';
import User, { UserType } from '../../src/entity/user/user';
import UserService from '../../src/service/user-service';
import AuthenticationService from '../../src/service/authentication-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import QRService from '../../src/service/qr-service';
import ResetToken from '../../src/entity/authenticator/reset-token';
import QRAuthenticator from '../../src/entity/authenticator/qr-authenticator';
import { emitJson, withBackend, findUserByEmail } from './core';

/** `wallet/session`: maintenance, password reset tokens and QR sign-in. */
export function register(program: Command): void {
  program
    .command('set-maintenance')
    .description('Turn maintenance mode on or off through ServerSettingsStore')
    .option('--on', 'Enable maintenance mode')
    .option('--off', 'Disable maintenance mode')
    .action(async (opts: { on?: boolean; off?: boolean }) => {
      if (opts.on === opts.off) throw new Error('Pass exactly one of --on or --off.');
      const result = await withBackend(async () => {
        await ServerSettingsStore.getInstance().setSetting('maintenanceMode', opts.on === true);
        return { ok: true, maintenanceMode: opts.on === true };
      });
      emitJson(result);
    });

  program
    .command('arrange-reset-token')
    .description('Issue a password reset token through AuthenticationService and print it')
    .requiredOption('--email <email>', 'Email of the local user')
    .option('--expired', 'Make the token expire in the past', false)
    .action(async (opts: { email: string; expired: boolean }) => {
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await findUserByEmail(manager, opts.email);
        if (!user) throw new Error(`User not found (${opts.email}).`);
        const { resetToken, password } = await new AuthenticationService(manager).createResetToken(user);
        if (opts.expired) {
          resetToken.expires = new Date(Date.now() - 60_000);
          await manager.save(resetToken);
        }
        return {
          ok: true,
          accountMail: user.email,
          token: password,
          expires: resetToken.expires.toISOString(),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-reset-token')
    .description('Show the stored reset token row of a user (hash and expiry), if any')
    .requiredOption('--email <email>', 'User email')
    .action(async (opts: { email: string }) => {
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await findUserByEmail(manager, opts.email);
        const rows = user
          ? await manager.find(ResetToken, {
            where: { userId: user.id },
            order: { createdAt: 'DESC', id: 'DESC' },
          })
          : [];
        const newest = rows[0] ?? null;
        return {
          ok: true,
          userExists: user !== null,
          resetToken: newest ? { hash: newest.hash, expires: newest.expires.toISOString() } : null,
          resetTokens: rows.map((row) => ({ hash: row.hash, expires: row.expires.toISOString() })),
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-qr-session')
    .description('Create a point of sale and a QR sign-in session bound to it through QRService')
    .option('--name <name>', 'Name of the point of sale', 'Scenario Till')
    .option('--cancelled', 'Cancel the session after creating it', false)
    .action(async (opts: { name: string; cancelled: boolean }) => {
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const owner = await manager.findOne(User, {
          ...UserService.getOptions({ allowDeleted: false }),
          where: { type: UserType.ORGAN, deleted: false },
        });
        if (!owner) throw new Error('No organ found to own the point of sale; run reset first.');
        const revision = await new PointOfSaleService().createPointOfSale({
          ownerId: owner.id,
          name: opts.name,
          containers: [],
          useAuthentication: true,
        }, owner);
        if (!revision) throw new Error('Failed to create the point of sale.');

        const qrService = new QRService(manager);
        const qr = await qrService.create(revision.pointOfSale);
        if (opts.cancelled) await qrService.cancel(qr);
        return {
          ok: true,
          sessionId: qr.sessionId,
          pointOfSale: { id: revision.pointOfSale.id, name: revision.name },
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-qr-session')
    .description('Show the status and confirming user of a QR sign-in session')
    .requiredOption('--session-id <id>', 'QR session ID')
    .action(async (opts: { sessionId: string }) => {
      const result = await withBackend(async (connection) => {
        const qr = await connection.manager.findOne(QRAuthenticator, {
          where: { sessionId: opts.sessionId },
          relations: { user: true },
        });
        if (!qr) throw new Error(`QR session not found (${opts.sessionId}).`);
        return { ok: true, status: qr.status, userId: qr.user?.id ?? null };
      });
      emitJson(result);
    });
}
