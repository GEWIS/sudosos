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
 * @module audit-logs
 */

import { isDeepStrictEqual } from 'node:util';
import log4js, { Logger } from 'log4js';
import {
  And, Equal, FindManyOptions, FindOperator, FindOptionsWhereProperty, In, IsNull, Not,
} from 'typeorm';
import WithManager from '../database/with-manager';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import User, { UserType } from '../entity/user/user';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import PointOfSaleService from './point-of-sale-service';
import UserService from './user-service';
import { AuditLogEntryResponse } from '../controller/response/audit-log-response';
import { PaginationParameters } from '../helpers/pagination';
import { applyConfiguredLogLevel } from '../helpers/logging';
import QueryFilter from '../helpers/query-filter';

/**
 * Who performed a mutation: a user, or the part of the system that did it on its own.
 */
export type AuditActor = User | SystemActor;

const SYSTEM_ACTOR_NAMES: Record<SystemActor, string> = {
  [SystemActor.TASK_QUEUE]: 'Background tasks',
  [SystemActor.LDAP_SYNC]: 'LDAP sync',
  [SystemActor.GEWISDB_SYNC]: 'GEWISDB sync',
  [SystemActor.USER_EXPIRY]: 'Account expiry',
  [SystemActor.STRIPE]: 'Stripe',
  [SystemActor.PAYMENT_LINK]: 'Public payment link',
  [SystemActor.PASSWORD_RESET_REQUEST]: 'Password reset request',
};

/**
 * The mutation passed to {@link AuditService.log}.
 */
export interface AuditEvent {
  action: AuditAction;
  entityType: AuditEntityType;

  /**
   * The id of the mutated object, stored as a string so that numeric ids and
   * uuids (payment requests) fit the same column. Absent for mutations that do
   * not concern a single row.
   */
  entityId?: number | string;

  /**
   * The fields that changed, keyed by field name. Only worth filling in where the
   * old and new value are already at hand.
   */
  changes?: Record<string, unknown>;
}

/**
 * The recorded change of one field, keyed by field name in {@link AuditEvent.changes}.
 */
export interface AuditFieldChange {
  before: unknown;
  after: unknown;
}

export interface AuditLogFilterParameters {
  actorId?: number;
  systemActor?: SystemActor;
  /** Only mutations by the system (true), or only the others (false), which include those of removed users. */
  automated?: boolean;
  /** Only mutations with one of these actions. */
  actions?: AuditAction[];
  /** Only mutations of one of these kinds of object. */
  entityTypes?: AuditEntityType[];
  entityId?: string;
  fromDate?: Date;
  tillDate?: Date;
}

/**
 * Records and reads the audit log.
 *
 * Entries are append-only. There is deliberately no way to update or delete one,
 * and no retention job that expires them: bookkeeping needs the trail to stay
 * complete.
 */
export default class AuditService extends WithManager {
  private logger: Logger = log4js.getLogger('Audit');

  public constructor(...args: ConstructorParameters<typeof WithManager>) {
    super(...args);
    applyConfiguredLogLevel(this.logger);
  }

  /**
   * Transforms an audit log entry into a response.
   * @param entry - The entry to convert, with its actor loaded.
   * @param pointOfSale - The current revision of the point of sale whose account is the actor. See
   * {@link getActorPointsOfSale} to load them for a list of entries.
   */
  public static asAuditLogEntryResponse(
    entry: AuditLogEntry, pointOfSale?: PointOfSaleRevision,
  ): AuditLogEntryResponse {
    const actor = entry.actor ? UserService.asBaseUserResponse(entry.actor, false) : undefined;
    return {
      id: entry.id,
      createdAt: entry.createdAt.toISOString(),
      updatedAt: entry.updatedAt.toISOString(),
      version: entry.version,
      actor,
      actorName: entry.actorName,
      pointOfSale: pointOfSale ? PointOfSaleService.asBasePointOfSaleResponse(pointOfSale) : undefined,
      apiKey: actor?.apiKey,
      systemActor: entry.systemActor ?? undefined,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? undefined,
      changes: entry.changes ?? undefined,
    };
  }

  /**
   * Returns the fields whose value differs between two snapshots of the same object,
   * each with its value before and after. Values are compared by their JSON form,
   * regardless of key order, so an equal amount or date in a new object counts as
   * unchanged. A field missing from one snapshot counts as null there, and so does
   * an undefined value.
   * @param before - The object before the mutation.
   * @param after - The object after the mutation.
   * @returns The changed fields, or undefined when nothing changed.
   */
  public static diff(
    before: Record<string, unknown>, after: Record<string, unknown>,
  ): Record<string, AuditFieldChange> | undefined {
    const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null));
    const changes: Record<string, AuditFieldChange> = {};
    new Set([...Object.keys(before), ...Object.keys(after)]).forEach((field) => {
      const previous = asJson(before[field]);
      const current = asJson(after[field]);
      if (!isDeepStrictEqual(previous, current)) {
        changes[field] = { before: previous, after: current };
      }
    });
    return Object.keys(changes).length > 0 ? changes : undefined;
  }

  private static nameOf(actor: User): string {
    return `${actor.firstName} ${actor.lastName}`.trim();
  }

  /**
   * Records a mutation.
   *
   * When the caller already runs the mutation in a transaction, construct this
   * service with that transaction's manager: the entry then commits with the
   * mutation, and a rolled back mutation leaves no entry claiming it happened.
   *
   * The `AUDIT` log line is emitted once the entry is written, which inside a
   * transaction is before it commits. The table is the record; the log line is a
   * pointer to it.
   * @param actor - The user that performed the mutation, or the part of the system
   * that performed it when no user was involved.
   * @param event - The mutation to record.
   */
  public async log(actor: AuditActor, event: AuditEvent): Promise<AuditLogEntry> {
    // Append-only table: insert (not save/upsert) so an id can never update an existing row.
    const { identifiers } = await this.manager.insert(AuditLogEntry, {
      ...await this.describeActor(actor),
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId !== undefined ? String(event.entityId) : null,
      changes: event.changes ?? null,
    });
    const entry = await this.manager.findOneOrFail(AuditLogEntry, {
      where: { id: identifiers[0].id },
    });

    this.logger.audit(event.action, {
      entityType: event.entityType,
      entityId: event.entityId,
      actorId: entry.actor?.id,
      systemActor: entry.systemActor ?? undefined,
      auditLogEntryId: entry.id,
    });

    return entry;
  }

  private async describeActor(
    actor: AuditActor,
  ): Promise<{ actor: { id: number } | null, actorName: string, systemActor: SystemActor | null }> {
    if (typeof actor === 'string') {
      return { actor: null, actorName: SYSTEM_ACTOR_NAMES[actor], systemActor: actor };
    }
    // The actor usually comes from a token, which carries the name as it was at login.
    // Read the current one, so the entry holds the name the actor had at the time.
    const current = await this.manager.findOne(User, UserService.getOptions({
      id: actor.id, allowDeleted: true, allowPos: true, allowApiKey: true,
    }));
    return { actor: { id: actor.id }, actorName: AuditService.nameOf(current ?? actor), systemActor: null };
  }

  public static getOptions(filters: AuditLogFilterParameters): FindManyOptions<AuditLogEntry> {
    const systemActor: FindOperator<SystemActor>[] = [];
    if (filters.systemActor !== undefined) systemActor.push(Equal(filters.systemActor));
    if (filters.automated !== undefined) systemActor.push(filters.automated ? Not(IsNull()) : IsNull());

    return {
      where: {
        actor: { id: filters.actorId },
        systemActor: systemActor.length > 0 ? And(...systemActor) : undefined,
        action: filters.actions && In(filters.actions),
        entityType: filters.entityTypes && In(filters.entityTypes),
        entityId: filters.entityId,
        createdAt: QueryFilter.createFilterWhereDate(filters.fromDate, filters.tillDate) as FindOptionsWhereProperty<Date>,
      },
      order: { createdAt: 'DESC', id: 'DESC' },
    };
  }

  /**
   * Gets the recorded mutations, newest first.
   * @param filters - The filters to apply.
   * @param pagination - The pagination to apply.
   */
  public async getAuditLogEntries(
    filters: AuditLogFilterParameters = {},
    pagination: PaginationParameters = {},
  ): Promise<[AuditLogEntry[], number]> {
    const { take, skip } = pagination;
    return this.manager.findAndCount(AuditLogEntry, {
      ...AuditService.getOptions(filters),
      take,
      skip,
    });
  }

  /**
   * Loads the points of sale whose accounts performed the given mutations, with one query for all
   * entries. Includes soft-deleted points of sale.
   * @param entries - The entries to look up, with their actors loaded.
   * @returns The current revisions by the id of the actor. Other actors are left out.
   */
  public async getActorPointsOfSale(entries: AuditLogEntry[]): Promise<Map<number, PointOfSaleRevision>> {
    const actorIds = new Set(entries
      .filter((e) => e.actor?.type === UserType.POINT_OF_SALE)
      .map((e) => e.actor.id));
    return new PointOfSaleService(this.manager).getCurrentRevisionsByUserIds([...actorIds]);
  }
}
