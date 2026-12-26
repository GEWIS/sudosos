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
 * @module service-messages
 */

import { MoreThan } from 'typeorm';
import ServiceMessage, { ServiceMessageLevel } from '../entity/service-message';
import ServiceMessageRequest from '../controller/request/service-message-request';
import {
  PublicServiceMessageResponse,
  ServiceMessageResponse,
} from '../controller/response/service-message-response';
import WithManager, { runInTransaction } from '../database/with-manager';
import { InvalidInputError, NotFoundError } from '../errors';
import { PaginationParameters } from '../helpers/pagination';
import User from '../entity/user/user';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

const TITLE_MAX_LENGTH = 120;
const TEXT_MAX_LENGTH = 2000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:[zZ]|[+-]\d{2}:?\d{2})?)?$/;

function parseIsoDate(value: unknown, field: string): Date {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new InvalidInputError(`${field} must be a valid ISO 8601 date.`);
  }
  const trimmed = value.trim();
  if (!ISO_DATE.test(trimmed)) {
    throw new InvalidInputError(`${field} must be a valid ISO 8601 date.`);
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    throw new InvalidInputError(`${field} must be a valid ISO 8601 date.`);
  }
  return date;
}

function parseRequiredText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw new InvalidInputError(`${field} must be a non-empty string of at most ${maxLength} characters.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new InvalidInputError(`${field} must be a non-empty string of at most ${maxLength} characters.`);
  }
  if (trimmed.length > maxLength) {
    throw new InvalidInputError(`${field} must be a non-empty string of at most ${maxLength} characters.`);
  }
  return trimmed;
}

function parseOptionalText(value: unknown, field: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new InvalidInputError(`${field} must be a string of at most ${maxLength} characters.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLength) {
    throw new InvalidInputError(`${field} must be at most ${maxLength} characters.`);
  }
  return trimmed;
}

function isAbsentTimeframe(value: unknown): boolean {
  return value === undefined || value === null
    || (typeof value === 'string' && value.trim() === '');
}

export default class ServiceMessageService extends WithManager {
  /**
   * Maps a request to an unsaved service message, validating and normalizing its fields.
   * @param serviceMessageReq - The fields of the message; dates are ISO 8601 strings.
   * @param now - The moment used to check that `showUntil` is strictly in the future.
   * @throws InvalidInputError when a field has an invalid value; the message names the field.
   */
  public static asServiceMessage(
    serviceMessageReq: ServiceMessageRequest, now: Date = new Date(),
  ): ServiceMessage {
    if (!serviceMessageReq || typeof serviceMessageReq !== 'object') {
      throw new InvalidInputError('Service message request must be an object.');
    }

    const rawLevel = serviceMessageReq.level;
    const level = typeof rawLevel === 'string' ? rawLevel.trim() : rawLevel;
    if (typeof level !== 'string' || !Object.values(ServiceMessageLevel).includes(level as ServiceMessageLevel)) {
      throw new InvalidInputError(
        `level must be one of: ${Object.values(ServiceMessageLevel).join(', ')}.`,
      );
    }

    const titleEn = parseRequiredText(serviceMessageReq.titleEn, 'titleEn', TITLE_MAX_LENGTH);
    const textEn = parseRequiredText(serviceMessageReq.textEn, 'textEn', TEXT_MAX_LENGTH);
    const titleNl = parseOptionalText(serviceMessageReq.titleNl, 'titleNl', TITLE_MAX_LENGTH);
    const textNl = parseOptionalText(serviceMessageReq.textNl, 'textNl', TEXT_MAX_LENGTH);

    const showUntil = parseIsoDate(serviceMessageReq.showUntil, 'showUntil');
    if (showUntil.getTime() <= now.getTime()) {
      throw new InvalidInputError('showUntil must be a date strictly in the future.');
    }

    if (serviceMessageReq.maintenance !== undefined && typeof serviceMessageReq.maintenance !== 'boolean') {
      throw new InvalidInputError('maintenance must be a boolean.');
    }
    const maintenance = serviceMessageReq.maintenance ?? false;

    let timeframeStart: Date | null = null;
    let timeframeEnd: Date | null = null;
    const startAbsent = isAbsentTimeframe(serviceMessageReq.timeframeStart);
    const endAbsent = isAbsentTimeframe(serviceMessageReq.timeframeEnd);
    if (startAbsent !== endAbsent) {
      throw new InvalidInputError('timeframeStart and timeframeEnd must both be provided or both be omitted.');
    }
    if (!startAbsent) {
      timeframeStart = parseIsoDate(serviceMessageReq.timeframeStart, 'timeframeStart');
      timeframeEnd = parseIsoDate(serviceMessageReq.timeframeEnd, 'timeframeEnd');
      if (timeframeEnd.getTime() <= timeframeStart.getTime()) {
        throw new InvalidInputError('timeframeEnd must be after timeframeStart.');
      }
    }

    return {
      level: level as ServiceMessageLevel,
      titleEn,
      textEn,
      titleNl,
      textNl,
      showUntil,
      maintenance,
      timeframeStart,
      timeframeEnd,
    } as ServiceMessage;
  }

  /**
   * Maps a service message to its authenticated response. Unset Dutch and
   * timeframe fields are left out.
   */
  public static asServiceMessageResponse(serviceMessage: ServiceMessage): ServiceMessageResponse {
    if (!serviceMessage) {
      return undefined;
    }
    return {
      id: serviceMessage.id,
      createdAt: serviceMessage.createdAt.toISOString(),
      updatedAt: serviceMessage.updatedAt.toISOString(),
      version: serviceMessage.version,
      level: serviceMessage.level,
      titleEn: serviceMessage.titleEn,
      textEn: serviceMessage.textEn,
      ...(serviceMessage.titleNl != null ? { titleNl: serviceMessage.titleNl } : {}),
      ...(serviceMessage.textNl != null ? { textNl: serviceMessage.textNl } : {}),
      showUntil: serviceMessage.showUntil.toISOString(),
      maintenance: serviceMessage.maintenance,
      ...(serviceMessage.timeframeStart != null
        ? { timeframeStart: serviceMessage.timeframeStart.toISOString() } : {}),
      ...(serviceMessage.timeframeEnd != null
        ? { timeframeEnd: serviceMessage.timeframeEnd.toISOString() } : {}),
    };
  }

  /**
   * Maps a service message to its public response, hiding internal fields.
   */
  public static asPublicServiceMessageResponse(
    serviceMessage: ServiceMessage,
  ): PublicServiceMessageResponse {
    if (!serviceMessage) {
      return undefined;
    }
    return {
      id: serviceMessage.id,
      level: serviceMessage.level,
      titleEn: serviceMessage.titleEn,
      textEn: serviceMessage.textEn,
      ...(serviceMessage.titleNl != null ? { titleNl: serviceMessage.titleNl } : {}),
      ...(serviceMessage.textNl != null ? { textNl: serviceMessage.textNl } : {}),
      ...(serviceMessage.timeframeStart != null
        ? { timeframeStart: serviceMessage.timeframeStart.toISOString() } : {}),
      ...(serviceMessage.timeframeEnd != null
        ? { timeframeEnd: serviceMessage.timeframeEnd.toISOString() } : {}),
      maintenance: serviceMessage.maintenance,
    };
  }

  private static auditedFields(serviceMessage: ServiceMessage): Record<string, unknown> {
    return {
      level: serviceMessage.level,
      titleEn: serviceMessage.titleEn,
      textEn: serviceMessage.textEn,
      titleNl: serviceMessage.titleNl ?? null,
      textNl: serviceMessage.textNl ?? null,
      showUntil: serviceMessage.showUntil.toISOString(),
      maintenance: serviceMessage.maintenance,
      timeframeStart: serviceMessage.timeframeStart ? serviceMessage.timeframeStart.toISOString() : null,
      timeframeEnd: serviceMessage.timeframeEnd ? serviceMessage.timeframeEnd.toISOString() : null,
    };
  }

  /**
   * Returns service messages, including expired ones, newest first.
   * @param pagination - Optional `take` and `skip` bounds.
   * @returns The matching service messages and the total count.
   */
  public async getServiceMessages(
    pagination: PaginationParameters = {},
  ): Promise<[ServiceMessage[], number]> {
    const { take, skip } = pagination;
    return this.manager.findAndCount(ServiceMessage, {
      order: { createdAt: 'DESC', id: 'DESC' },
      take,
      skip,
    });
  }

  /**
   * Returns the service messages whose `showUntil` is strictly in the future, newest first.
   * @param now - The moment to compare `showUntil` against.
   */
  public async getActiveServiceMessages(now: Date = new Date()): Promise<ServiceMessage[]> {
    return this.manager.find(ServiceMessage, {
      where: { showUntil: MoreThan(now) },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  /**
   * Saves a new service message, together with the audit entry for it.
   * @param serviceMessageReq - The fields of the new message; dates are ISO 8601 strings.
   * @param actor - The user recorded in the audit log.
   * @throws InvalidInputError when a field has an invalid value; the message names the field.
   */
  public async createServiceMessage(
    serviceMessageReq: ServiceMessageRequest, actor: User,
  ): Promise<ServiceMessage> {
    const serviceMessage = ServiceMessageService.asServiceMessage(serviceMessageReq);
    return runInTransaction(this.manager, async (manager) => {
      const saved = await manager.save(ServiceMessage, serviceMessage);
      await new AuditService(manager).log(actor, {
        action: AuditAction.SERVICE_MESSAGE_CREATE,
        entityType: AuditEntityType.SERVICE_MESSAGE,
        entityId: saved.id,
        changes: ServiceMessageService.auditedFields(saved),
      });
      return saved;
    });
  }

  /**
   * Replaces all editable fields of an existing service message, together with an
   * audit entry when at least one field changed.
   * @param id - The id of the message to replace.
   * @param serviceMessageReq - The replacement fields; dates are ISO 8601 strings.
   * @param actor - The user recorded in the audit log.
   * @throws NotFoundError when the message does not exist.
   * @throws InvalidInputError when a field has an invalid value; the message names the field.
   */
  public async updateServiceMessage(
    id: number, serviceMessageReq: ServiceMessageRequest, actor: User,
  ): Promise<ServiceMessage> {
    return runInTransaction(this.manager, async (manager) => {
      const existing = await manager.findOne(ServiceMessage, { where: { id } });
      if (!existing) {
        throw new NotFoundError('Service message not found.');
      }

      const normalized = ServiceMessageService.asServiceMessage(serviceMessageReq);
      const before = ServiceMessageService.auditedFields(existing);

      existing.level = normalized.level;
      existing.titleEn = normalized.titleEn;
      existing.textEn = normalized.textEn;
      existing.titleNl = normalized.titleNl;
      existing.textNl = normalized.textNl;
      existing.showUntil = normalized.showUntil;
      existing.maintenance = normalized.maintenance;
      existing.timeframeStart = normalized.timeframeStart;
      existing.timeframeEnd = normalized.timeframeEnd;

      const saved = await manager.save(ServiceMessage, existing);
      const changes = AuditService.diff(before, ServiceMessageService.auditedFields(saved));
      if (changes) {
        await new AuditService(manager).log(actor, {
          action: AuditAction.SERVICE_MESSAGE_UPDATE,
          entityType: AuditEntityType.SERVICE_MESSAGE,
          entityId: id,
          changes,
        });
      }
      return saved;
    });
  }

  /**
   * Immediately deletes the requested service message, together with an audit entry
   * holding a snapshot of the deleted fields.
   * @param id - The id of the message to delete.
   * @param actor - The user recorded in the audit log.
   * @throws NotFoundError when the message does not exist.
   */
  public async deleteServiceMessage(id: number, actor: User): Promise<ServiceMessage> {
    return runInTransaction(this.manager, async (manager) => {
      const existing = await manager.findOne(ServiceMessage, { where: { id } });
      if (!existing) {
        throw new NotFoundError('Service message not found.');
      }

      await manager.delete(ServiceMessage, id);
      await new AuditService(manager).log(actor, {
        action: AuditAction.SERVICE_MESSAGE_DELETE,
        entityType: AuditEntityType.SERVICE_MESSAGE,
        entityId: id,
        changes: ServiceMessageService.auditedFields(existing),
      });
      return existing;
    });
  }
}
