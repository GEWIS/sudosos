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
import type { FindOptionsWhere } from 'typeorm';
import Config from '../../src/config';
import ApiKey from '../../src/entity/api-key';
import { toDutchDay } from '../../src/helpers/timestamps';
import { API_KEY_SCOPES, type ApiKeyScope } from '../../src/rbac/api-key-scopes';
import RoleManager from '../../src/rbac/role-manager';
import ApiKeyService from '../../src/service/api-key-service';
import { emitJson, findUserByEmail, parseIntOption, withBackend } from './core';

const DAY_MS = 24 * 60 * 60 * 1000;
// The creator does not matter for what a key can do, so any scope can be arranged for anyone.
const ACTOR_ROLES = ['Super admin'];

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice API key fixtures require NODE_ENV=test');
  }
}

function collectOption(value: string, previous: string[]): string[] {
  return [...previous, value];
}

function parseScopeSpec(spec: string): ApiKeyScope {
  const [action, entity, rawAttributes] = spec.split(':').map((part) => part.trim());
  const attributes = (rawAttributes ?? '').split(',').filter((attribute) => attribute.length > 0);
  if (!action || !entity || attributes.length === 0) {
    throw new Error(`Invalid --scope "${spec}". Expected <action>:<entity>:<attr1,attr2>.`);
  }
  return { action, entity, attributes };
}

function everyScope(): ApiKeyScope[] {
  return API_KEY_SCOPES.map(({ entity, action, attributes, optionalAttributes }) => ({
    entity, action, attributes: [...attributes, ...optionalAttributes],
  }));
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY_MS);
}

export function register(program: Command): void {
  program
    .command('arrange-api-key')
    .description('Create an API key and print its secret')
    .requiredOption('--name <name>', 'Name of the key')
    .requiredOption('--created-by-email <email>', 'Who created the key')
    .option(
      '--scope <spec>',
      'Repeatable scope in <action>:<entity>:<attr1,attr2> format',
      collectOption,
      [],
    )
    .option('--all-scopes', 'Give the key every scope a key can have', false)
    .option('--expires-in-days <days>', 'Days until the last day the key works, negative for an expired key. Leave out for a key that never expires')
    .option('--last-used-days-ago <days>', 'Days since the key was last used. Leave out for a key that was never used')
    .action(async (opts: {
      name: string;
      createdByEmail: string;
      scope: string[];
      allScopes: boolean;
      expiresInDays?: string;
      lastUsedDaysAgo?: string;
    }) => {
      requireTest();
      const scopes = opts.allScopes ? everyScope() : opts.scope.map(parseScopeSpec);
      const expiresOn = opts.expiresInDays === undefined
        ? null : toDutchDay(daysFromNow(parseIntOption(opts.expiresInDays, '--expires-in-days')));
      const lastUsedAt = opts.lastUsedDaysAgo === undefined
        ? null : daysFromNow(-parseIntOption(opts.lastUsedDaysAgo, '--last-used-days-ago'));

      const result = await withBackend(async ({ manager }) => {
        const user = await findUserByEmail(manager, opts.createdByEmail);
        if (!user) throw new Error(`User not found (${opts.createdByEmail}).`);
        const { apiKey, secret } = await new ApiKeyService(manager).createApiKey(
          { name: opts.name, scopes },
          { user, roles: ACTOR_ROLES, roleManager: new RoleManager() },
        );
        // Written directly, because the service refuses a day in the past.
        await manager.update(ApiKey, { id: apiKey.id }, { expiresOn, lastUsedAt });
        return { id: apiKey.id, name: apiKey.name, prefix: apiKey.prefix, expiresOn, secret };
      });
      emitJson(result);
    });

  program
    .command('inspect-api-key')
    .description('Print an API key without its hash, or null when no key has that name')
    .requiredOption('--name <name>', 'Name of the key')
    .action(async (opts: { name: string }) => {
      requireTest();
      const result = await withBackend(async ({ manager }) => {
        const where: FindOptionsWhere<ApiKey> = { name: opts.name };
        const apiKey = await manager.findOne(ApiKey, { ...ApiKeyService.getOptions(), where });
        return apiKey && ApiKeyService.asApiKeyResponse(apiKey);
      });
      emitJson(result);
    });
}
