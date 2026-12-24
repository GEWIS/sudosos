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

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { Command } from 'commander';
import type { EntityManager } from 'typeorm';
import TokenHandler from '../../src/authentication/token-handler';
import Config from '../../src/config';
import TillPairingSession from '../../src/entity/authenticator/till-pairing-session';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import RoleManager from '../../src/rbac/role-manager';
import ServerSettingsStore from '../../src/server-settings/server-settings-store';
import AuthenticationService from '../../src/service/authentication-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import { emitJson, findScenarioActor, parseIntOption, withBackend } from './core';

const SECONDS_PER_DAY = 24 * 60 * 60;

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Till pairing fixtures require NODE_ENV=test');
  }
}

/** Signs with the key of the running backend, so that its token middleware accepts the result. */
async function createTokenHandler(): Promise<TokenHandler> {
  const privateKey = crypto.createPrivateKey(await fs.readFile(Config.get().auth.jwtKeyPath));
  return new TokenHandler({
    algorithm: 'RS512',
    publicKey: crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    expiry: ServerSettingsStore.getInstance().getSetting('jwtExpiryDefault') as number,
  });
}

async function findSession(manager: EntityManager, sessionId: string): Promise<TillPairingSession> {
  return manager.findOneOrFail(TillPairingSession, { where: { sessionId } });
}

/** The state of a session. Its code and the hash of its device secret stay out of the output. */
function describeSession(session: TillPairingSession) {
  return {
    sessionId: session.sessionId,
    status: session.status,
    failedAttempts: session.failedAttempts,
    pointOfSaleId: session.pointOfSaleId,
    approvedById: session.approvedById,
    expiresAt: session.expiresAt.toISOString(),
  };
}

/** `pos/till-pairing`: pairing sessions, till tokens and deleted tills. */
export function register(program: Command): void {
  program
    .command('expire-till-pairing')
    .description('Move a till pairing session past its expiry')
    .requiredOption('--session-id <id>', 'Pairing session ID')
    .action(async (opts: { sessionId: string }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => {
        const session = await findSession(manager, opts.sessionId);
        await manager.update(TillPairingSession, session.sessionId, {
          expiresAt: new Date(Date.now() - 60_000),
        });
        return { ok: true, session: describeSession(await findSession(manager, opts.sessionId)) };
      }));
    });

  program
    .command('inspect-till-pairing')
    .description('Inspect a till pairing session: its state, wrong codes, point of sale and approver')
    .requiredOption('--session-id <id>', 'Pairing session ID')
    .action(async (opts: { sessionId: string }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => ({
        ok: true,
        session: describeSession(await findSession(manager, opts.sessionId)),
      })));
    });

  program
    .command('arrange-till-token')
    .description('Mint the token that a till holds after it was paired with a point of sale')
    .requiredOption('--pos-id <id>', 'Point of sale ID')
    .option('--expires-in-days <n>', 'Lifetime in whole days (default: the server setting)')
    .action(async (opts: { posId: string; expiresInDays?: string }) => {
      requireTest();
      const posId = parseIntOption(opts.posId, '--pos-id');
      const days = opts.expiresInDays === undefined
        ? undefined
        : parseIntOption(opts.expiresInDays, '--expires-in-days');
      if (days !== undefined && days < 1) throw new Error('--expires-in-days must be at least 1.');
      emitJson(await withBackend(async ({ manager }) => {
        const service = new PointOfSaleService(manager);
        const pointOfSale = await manager.findOne(PointOfSale, {
          where: { id: posId },
          relations: { user: { pointOfSale: true } },
        });
        if (!pointOfSale) throw new Error(`Point of sale ${posId} not found.`);
        const expiry = days === undefined
          ? ServerSettingsStore.getInstance().getSetting('jwtExpiryPointOfSale') as number
          : days * SECONDS_PER_DAY;
        const { token } = await new AuthenticationService(manager).getSaltedToken({
          user: pointOfSale.user,
          context: { roleManager: new RoleManager(), tokenHandler: await createTokenHandler() },
          expiry,
          posTokenVersion: await service.getTokenVersion(undefined, pointOfSale.user) ?? 0,
        });
        return { ok: true, posId, posUserId: pointOfSale.user.id, token };
      }));
    });

  program
    .command('delete-pos')
    .description('Delete a point of sale via PointOfSaleService, as the API does')
    .requiredOption('--pos-id <id>', 'Point of sale ID')
    .action(async (opts: { posId: string }) => {
      requireTest();
      const posId = parseIntOption(opts.posId, '--pos-id');
      emitJson(await withBackend(async ({ manager }) => {
        await new PointOfSaleService(manager).deletePointOfSale(posId, await findScenarioActor(manager));
        return { ok: true, posId };
      }));
    });
}
