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
 * This is the module page of the gewis-db-sync-service.
 *
 * @module GEWIS/gewis-db-sync-service
 */

import { UserSyncService } from '../../service/sync/user/user-sync-service';
import User, { UserType } from '../../entity/user/user';
import log4js, { Logger } from 'log4js';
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
import { ExternalServiceError, NotFoundError, OpenDepositsError } from '../../errors';
import AuditService from '../../service/audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../../entity/audit/audit-log-entry';
import { runInTransaction } from '../../database/with-manager';
import { afterCommit } from '../../subscriber/after-commit-subscriber';

export default class GewisDBSyncService extends UserSyncService {

  targets = [UserType.MEMBER];
  
  private api: MembersApi;

  private pinger: BasicApi;

  private logger: Logger = log4js.getLogger('GewisDBSyncService');

  constructor(gewisdbApiKey?: string, gewisdbApiUrl?: string, manager?: EntityManager) {
    super(manager);
    const config = Config.get();
    const basePath = gewisdbApiUrl ?? config.gewis.gewisdbApiUrl;
    const token = gewisdbApiKey ?? config.gewis.gewisdbApiKey;
    this.api = new MembersApi(new Configuration({ basePath, accessToken: () => token }));
    this.pinger = new BasicApi(new Configuration({ basePath, accessToken: () => token }));
    this.configureLogger(this.logger);
  }

  async guard(entity: User): Promise<boolean> {
    if (!(await super.guard(entity))) return false;
    
    const memberUser = await this.manager.findOne(MemberUser, { where: { user: { id: entity.id } }, relations: {
      user: true,
    } });
    return !!memberUser;
  }

  async pre(): Promise<void> {
    const ping = await this.pinger.healthGet().then(health => health.data);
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

    const dbMember = await this.api.membersLidnrGet(memberUser.memberId).then(member => member.data.data);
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
    if (GewisDBSyncService.isUpdateNeeded(memberUser, update)) {
      if (!isDryRun) {
        const user = memberUser.user;
        // Holds only the fields GEWISDB returned, so a missing field is not recorded as cleared.
        const after = { ...update, active: true };
        const before = Object.fromEntries(
          Object.keys(after).map((field) => [field, user[field as keyof typeof after]]),
        );
        const changes = UserService.diffForAudit(before, after);
        if (changes) {
          this.logger.info('gewisdb_sync.update_user', { userId: memberUser.userId });
          await runInTransaction(this.manager, async (manager) => {
            Object.assign(user, after);
            await manager.save(user);
            await new AuditService(manager).log(SystemActor.GEWISDB_SYNC, {
              action: AuditAction.USER_UPDATE,
              entityType: AuditEntityType.USER,
              entityId: user.id,
              changes,
            });
          });
        }
      }
      return true;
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
    // await this.manager.delete(MemberUser, memberUser);

    // Sync deleting a user is quite impactful, so we only do it if the setting is explicitly set.
    if (!(await GewisDBSyncService.getAllowDelete())) return;

    const currentBalance = await new BalanceService().getBalance(entity.id);
    const shouldDelete = currentBalance.amount.amount === 0;

    try {
      this.logger.trace('gewisdb_sync.down', { id: entity.id, balance: currentBalance.amount.amount, shouldDelete });
      
      if (!isDryRun) {
        const oldActive = entity.active;
        let u: User | undefined;
        let deleted = shouldDelete;
        try {
          const resolvedDepositIds = shouldDelete ? await new UserService(this.manager).resolveOpenDeposits(entity.id) : [];
          u = await this.closeUser(entity, shouldDelete, SystemActor.GEWISDB_SYNC, resolvedDepositIds);
        } catch (e) {
          if (!(e instanceof OpenDepositsError) || !shouldDelete) throw e;
          // An open deposit blocks deletion; deactivate the account so the ex-member
          // cannot keep spending while the deposit settles.
          this.logger.warn('gewisdb_sync.down.open_deposits', { id: entity.id, depositIds: e.depositIds });
          u = await this.closeUser(entity, false, SystemActor.GEWISDB_SYNC);
          deleted = false;
        }

        // If the user was active, and is now inactive, we send a notification
        const isFallingEdge = oldActive !== u.active && u.active === false;

        // Send notification to user
        if (!deleted && isFallingEdge) {
          this.logger.trace('gewisdb_sync.user_closed', { id: u.id });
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
    // We do not fetch anything.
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
