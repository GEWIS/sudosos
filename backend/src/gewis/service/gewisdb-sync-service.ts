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
 * @module GEWIS/gewis-db-sync-service
 */

import { UserSyncService } from '../../service/sync/user/user-sync-service';
import User, { UserType } from '../../entity/user/user';
import { getConfiguredLogger } from '../../helpers/logging';
import MemberUser from '../../entity/user/member-user';
import { webResponseToUpdate } from '../helpers/gewis-helper';
import BalanceService from '../../service/balance-service';
import UserService from '../../service/user-service';
import DineroTransformer from '../../entity/transformer/dinero-transformer';
import { BasicApi, Configuration, MembersApi } from 'gewisdb-ts-client';
import ServerSettingsStore from '../../server-settings/server-settings-store';
import { ISettings } from '../../entity/server-setting';
import { EntityManager } from 'typeorm';
import Notifier, { MembershipExpiryNotificationOptions } from '../../notifications';
import { NotificationTypes } from '../../notifications/notification-types';
import Config from '../../config';
import { ExternalServiceError, NotFoundError, RateLimitedError } from '../../errors';
import { SystemActor } from '../../entity/audit/audit-log-entry';
import { afterCommit } from '../../subscriber/after-commit-subscriber';

/**
 * Reads a `Retry-After` header, which holds either whole seconds or an HTTP date.
 * @returns The time to wait in milliseconds, or `undefined` if the header is missing or invalid.
 */
function parseRetryAfter(header: unknown): number | undefined {
  if (typeof header !== 'string') return undefined;
  if (/^\d+$/.test(header)) return Number(header) * 1000;

  const date = new Date(header);
  // `Date` also accepts values like `-5` and `1.5`, but only an HTTP date survives the round trip.
  if (date.toUTCString() !== header) return undefined;
  return Math.max(0, date.getTime() - Date.now());
}

/**
 * Waits for a GEWISDB response, turning an HTTP 429 into an error the sync manager can act on.
 * @throws RateLimitedError when GEWISDB limits the number of requests.
 */
async function limited<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error?.response?.status !== 429) throw error;
    // The original error is left out, because it holds the API key and the member number.
    throw new RateLimitedError('GEWISDB is limiting the number of requests', parseRetryAfter(error.response.headers?.['retry-after']));
  }
}

export default class GewisDBSyncService extends UserSyncService {

  targets = [UserType.MEMBER];
  
  private api: MembersApi;

  private pinger: BasicApi;

  protected logger = getConfiguredLogger('GewisDBSyncService');

  constructor(gewisdbApiKey?: string, gewisdbApiUrl?: string, manager?: EntityManager) {
    super(manager);
    const config = Config.get();
    const basePath = gewisdbApiUrl ?? config.gewis.gewisdbApiUrl;
    const token = gewisdbApiKey ?? config.gewis.gewisdbApiKey;
    const configuration = new Configuration({
      basePath, accessToken: () => token, baseOptions: { timeout: UserSyncService.REQUEST_TIMEOUT_MS },
    });
    this.api = new MembersApi(configuration);
    this.pinger = new BasicApi(configuration);
  }

  async guard(entity: User): Promise<boolean> {
    if (!(await super.guard(entity))) return false;
    
    const memberUser = await this.manager.findOne(MemberUser, { where: { user: { id: entity.id } }, relations: {
      user: true,
    } });
    return !!memberUser;
  }

  async pre(): Promise<void> {
    const ping = await limited(this.pinger.healthGet()).then(health => health.data);
    const ready = ping.sync_paused === false && ping.healthy === true;
    if (!ready) {
      throw new ExternalServiceError('GEWISDB is not ready for syncing');
    }
  }

  async sync(entity: User, isDryRun: boolean = false): Promise<boolean> {
    const memberUser = await this.manager.findOne(MemberUser, { where: { user: { id: entity.id } }, relations: {
      user: true,
    } });
    if (!memberUser) {
      throw new NotFoundError('Member User not found.');
    }

    const dbMember = await limited(this.api.membersLidnrGet(memberUser.memberId)).then(member => member.data.data);
    if (!dbMember) return false;

    const expirationDate = new Date(dbMember.expiration);
    const expired = new Date() > expirationDate;

    if (expired) {
      this.logger.info('gewisdb_sync.member_expired', { userId: memberUser.userId });
      return false;
    }

    if (dbMember.deleted) {
      this.logger.info('gewisdb_sync.member_deleted', { userId: memberUser.userId });
      return false;
    }

    const update = webResponseToUpdate(dbMember);
    if (!isDryRun && GewisDBSyncService.isUpdateNeeded(memberUser, update)) {
      this.logger.trace('gewisdb_sync.update_user', { userId: memberUser.userId });
      await new UserService(this.manager)
        .updateAndActivate(memberUser.userId, update, SystemActor.GEWISDB_SYNC);
    }
    return true;
  }

  private static async getAllowDelete(): Promise<boolean> {
    return ServerSettingsStore.getInstance().getSetting('allowGewisSyncDelete') as ISettings['allowGewisSyncDelete'];
  }

  async down(entity: User, isDryRun: boolean = false): Promise<void> {
    const memberUser = await this.manager.findOne(MemberUser, { where: { user: { id: entity.id } } });
    if (!memberUser) return;
    
    // We do not delete the MemberUser, for if we ever want to undo deletions and keep the link to the m-number.

    // Sync deleting a user is quite impactful, so we only do it if the setting is explicitly set.
    if (!(await GewisDBSyncService.getAllowDelete())) return;

    const currentBalance = await new BalanceService().getBalance(entity.id);
    const shouldDelete = currentBalance.amount.amount === 0;

    try {
      this.logger.trace('gewisdb_sync.down', { id: entity.id, balance: currentBalance.amount.amount, shouldDelete });
      
      if (!isDryRun) {
        const closed = await this.closeOrDeactivateUser(entity, shouldDelete, SystemActor.GEWISDB_SYNC);
        // The user was removed after this sync loaded them, so there is nobody to notify.
        if (!closed) return;

        if (closed.wasActive && !closed.user.deleted) {
          this.logger.trace('gewisdb_sync.user_closed', { id: entity.id });
          await afterCommit(this.manager, () => Notifier.getInstance().notify({
            type: NotificationTypes.MembershipExpiryNotification,
            userId: entity.id,
            params: new MembershipExpiryNotificationOptions(
              DineroTransformer.Instance.from(currentBalance.amount.amount),
            ),
          }));
        }
      }
    } catch (e) {
      this.logger.error('gewisdb_sync.down.failed', { id: entity.id }, e);
    }
  }

  fetch(): Promise<void> {
    // Members are fetched one at a time during `sync`, so there is nothing to fetch here.
    return Promise.resolve(undefined);
  }

  static isUpdateNeeded(memberUser: MemberUser, update: any): boolean {
    return memberUser.user.firstName !== update.firstName ||
        memberUser.user.lastName !== update.lastName ||
        memberUser.user.ofAge !== update.ofAge ||
        memberUser.user.email !== update.email ||
        !memberUser.user.active;
  }
}
