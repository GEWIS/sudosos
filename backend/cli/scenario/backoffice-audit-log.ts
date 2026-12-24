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
import type { EntityManager } from 'typeorm';
import Config from '../../src/config';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../src/entity/audit/audit-log-entry';
import User, { UserType } from '../../src/entity/user/user';
import AuditService, { type AuditActor } from '../../src/service/audit-service';
import UserService from '../../src/service/user-service';
import { emitJson, findScenarioActor, setCreatedAt, withBackend } from './core';

interface EntryInput {
  actorId?: number;
  systemActor?: SystemActor;
  removedAccount?: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId?: string;
  changes?: Record<string, unknown>;
  at: Date;
}

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice audit-log fixtures require NODE_ENV=test');
  }
}

function oneOf<T extends string>(label: string, value: unknown, options: T[]): T {
  const found = options.find((option) => option === value);
  if (!found) throw new Error(`Unknown ${label} "${String(value)}".`);
  return found;
}

function parseEntry(value: unknown): EntryInput {
  if (typeof value !== 'object' || value === null) throw new Error('Each entry must be an object.');
  const record = value as Record<string, unknown>;
  const at = new Date(String(record.at));
  if (Number.isNaN(at.getTime())) throw new Error(`Invalid entry time "${String(record.at)}".`);
  const actors = [record.actorId, record.systemActor, record.removedAccount];
  if (actors.filter((actor) => actor !== undefined).length !== 1) {
    throw new Error('Each entry needs exactly one of actorId, systemActor and removedAccount.');
  }
  return {
    actorId: record.actorId === undefined ? undefined : Number(record.actorId),
    systemActor: record.systemActor === undefined
      ? undefined
      : oneOf('systemActor', record.systemActor, Object.values(SystemActor)),
    removedAccount: record.removedAccount === undefined ? undefined : String(record.removedAccount),
    action: oneOf('action', record.action, Object.values(AuditAction)),
    entityType: oneOf('entityType', record.entityType, Object.values(AuditEntityType)),
    entityId: record.entityId === undefined ? undefined : String(record.entityId),
    changes: record.changes as Record<string, unknown> | undefined,
    at,
  };
}

function parseEntries(value: string): EntryInput[] {
  const parsed = JSON.parse(value) as unknown;
  if (!Array.isArray(parsed)) throw new Error('--entries must be a JSON array.');
  return parsed.map(parseEntry);
}

async function createAccountToRemove(manager: EntityManager, name: string): Promise<User> {
  const [firstName, ...lastNames] = name.split(' ');
  return new UserService(manager).createUser({
    firstName,
    lastName: lastNames.join(' '),
    email: '',
    type: UserType.MEMBER,
    ofAge: true,
    canGoIntoDebt: false,
  }, await findScenarioActor(manager));
}

async function requireAccount(manager: EntityManager, id: number): Promise<User> {
  const user = await manager.findOne(User, UserService.getOptions({ id, allowDeleted: true, allowPos: true }));
  if (!user) throw new Error(`User ${id} not found.`);
  return user;
}

/** Audit log. */
export function register(program: Command): void {
  program
    .command('arrange-audit-entries')
    .description('Write audit entries through AuditService with a chosen actor and time')
    .requiredOption(
      '--entries <json>',
      'JSON array of {actorId|systemActor|removedAccount, action, entityType, entityId?, changes?, at}',
    )
    .action(async (opts: { entries: string }) => {
      requireTest();
      const entries = parseEntries(opts.entries);
      const result = await withBackend(async ({ manager }) => {
        const removed = new Map<string, User>();
        const ids: number[] = [];
        for (const { actorId, systemActor, removedAccount, at, ...event } of entries) {
          let actor: AuditActor;
          if (removedAccount !== undefined) {
            actor = removed.get(removedAccount) ?? await createAccountToRemove(manager, removedAccount);
            removed.set(removedAccount, actor);
          } else {
            actor = systemActor ?? await requireAccount(manager, actorId!);
          }
          const entry = await new AuditService(manager).log(actor, event);
          // AuditService.log takes no time, so the entry is dated afterwards.
          await setCreatedAt(manager, AuditLogEntry, entry.id, at);
          ids.push(entry.id);
        }
        // Removing the row, unlike closing the account, clears the actor of its entries.
        for (const user of removed.values()) await manager.delete(User, user.id);
        return { ok: true, ids };
      });
      emitJson(result);
    });
}
