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


import WithManager, { runInTransaction } from '../database/with-manager';
import { FindManyOptions, FindOptionsRelations, In, Not } from 'typeorm';
import UserNotificationPreference, { NotificationChannels } from '../entity/notifications/user-notification-preference';
import QueryFilter from '../helpers/query-filter';
import User from '../entity/user/user';
import UserService from './user-service';
import { PaginationParameters } from '../helpers/pagination';
import {
  BaseUserNotificationPreferenceResponse,
} from '../controller/response/user-notification-preference-response';
import {
  UserNotificationPreferenceUpdateParams,
  UserNotificationPreferenceRequestParams,
} from '../controller/request/user-notification-preference-request';
import { NotificationTypeRegistry, NotificationTypes } from '../notifications/notification-types';
import { InvalidInputError, MandatoryNotificationPreferenceError } from '../errors';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

/**
 * @module notification
 */

export interface UserNotificationPreferenceFilterParams {
  userNotificationPreferenceId?: number;
  userId?: number;
  type?: string;
  channel?: string;
  enabled?: boolean;
  isMandatory?: boolean;
}

export default class UserNotificationPreferenceService extends WithManager {
  public static asUserNotificationPreferenceResponse(userNotificationPreference: UserNotificationPreference): BaseUserNotificationPreferenceResponse {
    return {
      id: userNotificationPreference.id,
      createdAt: userNotificationPreference.createdAt.toISOString(),
      updatedAt: userNotificationPreference.updatedAt.toISOString(),
      user: UserService.asBaseUserResponse(userNotificationPreference.user, false),
      type: userNotificationPreference.type,
      channel: userNotificationPreference.channel,
      enabled: userNotificationPreference.enabled,
      isMandatory: userNotificationPreference.isMandatory,
    };
  }

  private static isNotificationType(value: any): value is NotificationTypes {
    return Object.values(NotificationTypes).includes(value);
  }

  private static isNotificationChannel(value: any): value is NotificationChannels {
    return Object.values(NotificationChannels).includes(value);
  }

  public async createUserNotificationPreference(requestParams: UserNotificationPreferenceRequestParams): Promise<UserNotificationPreference> {
    const { userId, type, channel, enabled } = requestParams;

    if (!UserNotificationPreferenceService.isNotificationType(type)) {
      throw new InvalidInputError('Type is not a notification type');
    }

    if (!UserNotificationPreferenceService.isNotificationChannel(channel)) {
      throw new InvalidInputError('Channel is not a notification channel');
    }

    const user = await this.manager.findOne(User, UserService.getOptions({ id: userId, allowDeleted: true, allowPos: true }));

    const newUserNotificationPreference: UserNotificationPreference = Object.assign(new UserNotificationPreference(), {
      userId: userId,
      user: user,
      type: type,
      channel: channel,
      enabled: enabled,
    });

    await this.manager.save(newUserNotificationPreference);

    const options = UserNotificationPreferenceService.getOptions({ userNotificationPreferenceId: newUserNotificationPreference.id });
    return this.manager.findOne(UserNotificationPreference, options);
  }

  /**
   * Returns a single user notification preference with its user.
   * @param id - The id of the preference to return.
   */
  public async getSingleUserNotificationPreference(id: number): Promise<UserNotificationPreference | undefined> {
    return this.manager.findOne(
      UserNotificationPreference,
      UserNotificationPreferenceService.getOptions({ userNotificationPreferenceId: id }),
    );
  }

  public async getUserNotificationPreferences(params: UserNotificationPreferenceFilterParams = {}): Promise<UserNotificationPreference[]> {
    const options = { ...UserNotificationPreferenceService.getOptions(params) };

    return this.manager.find(UserNotificationPreference, { ...options });
  }

  /**
   * Returns matching preferences and their total count. When `userId` is given and the user
   * exists, creates any missing default preferences first.
   * @param params - Filters to combine; without any, everything is returned.
   * @param pagination - The page to return.
   */
  public async getPaginatedUserNotificationPreferences(params: UserNotificationPreferenceFilterParams = {},
    pagination: PaginationParameters = {}): Promise<[UserNotificationPreference[], number]> {
    if (params.userId !== undefined && await this.manager.exists(User, UserService.getOptions({ id: params.userId, allowDeleted: true, allowPos: true }))) {
      await this.ensureUserPreferences(params.userId);
    }
    const { take, skip } = pagination;
    return this.manager.findAndCount(UserNotificationPreference, {
      ...UserNotificationPreferenceService.getOptions(params), skip, take,
    });
  }

  /**
   * Changes a preference's `enabled` flag, the only field that can be updated in the database.
   * @param update - The preference to change and its new `enabled` value.
   * @param actor - The user updating the preference, recorded in the audit log.
   */
  public async updateUserNotificationPreference(
    update: UserNotificationPreferenceUpdateParams, actor: User,
  ): Promise<UserNotificationPreference> {
    return runInTransaction(this.manager, async (manager) => {
      const { userNotificationPreferenceId, enabled } = update;
      const base: UserNotificationPreference = await manager.findOne(
        UserNotificationPreference, UserNotificationPreferenceService.getOptions({ userNotificationPreferenceId },
        ));

      if (!base) {
        return undefined;
      }

      if (base.isMandatory) throw new MandatoryNotificationPreferenceError('Mandatory notification preferences cannot be changed.');

      await manager.update(UserNotificationPreference, { id: base.id }, { enabled });

      const enabledChange = AuditService.diff({ enabled: base.enabled }, { enabled });
      if (enabledChange) {
        await new AuditService(manager).log(actor, {
          action: AuditAction.USER_UPDATE_NOTIFICATION_PREFERENCE,
          entityType: AuditEntityType.USER,
          entityId: base.userId,
          changes: {
            type: base.type,
            channel: base.channel,
            ...enabledChange,
          },
        });
      }

      const options = UserNotificationPreferenceService.getOptions({ userNotificationPreferenceId: base.id });
      return manager.findOne(UserNotificationPreference, options);
    });
  }

  /** Reconcile a user's rows with current types and channels without overwriting choices. */
  private async ensureUserPreferences(userId: number): Promise<void> {
    const validTypes = Object.values(NotificationTypes);
    const validChannels = Object.values(NotificationChannels);
    const existing = await this.manager.find(UserNotificationPreference, {
      select: { id: true, type: true, channel: true }, where: { userId },
    });
    const staleIds = existing
      .filter(row => !validTypes.includes(row.type) || !validChannels.includes(row.channel))
      .map(row => row.id);
    if (staleIds.length) {
      await this.manager.delete(UserNotificationPreference, { id: In(staleIds) });
    }
    const missing: Partial<UserNotificationPreference>[] = [];
    for (const type of validTypes) {
      for (const channel of validChannels) {
        if (!existing.some(row => row.type === type && row.channel === channel)) {
          missing.push({ userId, type, channel, enabled: false });
        }
      }
    }
    if (missing.length) {
      await this.manager.createQueryBuilder().insert().into(UserNotificationPreference)
        .values(missing).orIgnore().updateEntity(false).execute();
    }
  }

  /** Creates missing preference rows for every user and deletes rows whose type or channel is no longer defined. */
  public async syncAllUserNotificationPreferences(): Promise<void> {
    await this.manager.delete(UserNotificationPreference, { type: Not(In(Object.values(NotificationTypes))) });
    await this.manager.delete(UserNotificationPreference, { channel: Not(In(Object.values(NotificationChannels))) });
    const users = await this.manager.find(User, {
      ...UserService.getOptions({ allowDeleted: true, allowPos: true }), relations: {}, select: { id: true },
    });
    for (const user of users) {
      await this.ensureUserPreferences(user.id);
    }
  }

  public static getOptions(params: UserNotificationPreferenceFilterParams): FindManyOptions<UserNotificationPreference> {
    const { isMandatory, ...restParams } = params;

    const filterMapping = {
      userNotificationPreferenceId: 'id',
      userId: 'userId',
      type: 'type',
      channel: 'channel',
      enabled: 'enabled',
    };

    const whereClause: any = QueryFilter.createFilterWhereClause(filterMapping, restParams);

    if (isMandatory !== undefined) {
      const allTypes = Object.values(NotificationTypes);
      const matchingTypes = allTypes.filter(type =>
        NotificationTypeRegistry.isTypeMandatory(type) === isMandatory,
      );

      if (restParams.type) {
        if (!matchingTypes.includes(restParams.type as NotificationTypes)) {
          whereClause.type = In([]);
        }
      } else {
        whereClause.type = In(matchingTypes);
      }
    }

    const relations: FindOptionsRelations<UserNotificationPreference> = {
      user: true,
    };

    return {
      where: whereClause,
      order: { createdAt: 'DESC', id: 'DESC' },
      relations,
    };
  }
}