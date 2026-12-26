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

import User, { LocalUserTypes } from '../entity/user/user';
import UserService from './user-service';
import WithManager from '../database/with-manager';
import { And, FindOptionsWhere, IsNull, LessThanOrEqual, MoreThan, Not } from 'typeorm';
import Notifier from '../notifications/notifier';
import { NotificationTypes } from '../notifications/notification-types';
import { UserAccountExpiredOptions, UserNearExpirationOptions } from '../notifications/notification-options';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import { getConfiguredLogger } from '../helpers/logging';
import { afterCommit } from '../subscriber/after-commit-subscriber';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';

/**
 * @module users
 */

export default class UserExpiryService extends WithManager {
  private logger = getConfiguredLogger('UserExpiryService');

  /**
   * Sets all local users whose `expiryDate` is at or before now to inactive.
   * Only affects accounts of local user types ({@link LocalUserTypes}) that are
   * currently active, not deleted, and have an expiryDate set.
   * Sends an account expired notification to each deactivated user after the
   * deactivation commits, so a rolled-back transaction never emails the user.
   * Users whose payout request waits are inactive already, so they are skipped until
   * the request is denied or cancelled.
   * @returns The users that were deactivated.
   */
  public async deactivateExpiredUsers(): Promise<User[]> {
    const expiryDate = And(Not(IsNull()), LessThanOrEqual(new Date()));
    const toDeactivate = await this.manager.find(User, {
      where: {
        ...UserService.getOptions({ active: true, type: LocalUserTypes }).where as FindOptionsWhere<User>,
        expiryDate,
      },
    });

    const results: User[] = [];
    for (const { id } of toDeactivate) {
      try {
        const u = await runInTransactionWithLockedUsers(this.manager, [id], async (manager) => {
          // Someone can have extended or deactivated the account since the list was loaded.
          const current = await manager.findOne(User, {
            where: {
              ...UserService.getOptions({ id, active: true, type: LocalUserTypes }).where as FindOptionsWhere<User>,
              expiryDate,
            },
          });
          if (!current) return undefined;
          current.active = false;
          await manager.save(User, current);
          await new AuditService(manager).log(SystemActor.USER_EXPIRY, {
            action: AuditAction.USER_UPDATE,
            entityType: AuditEntityType.USER,
            entityId: id,
            changes: { active: { before: true, after: false } },
          });
          return current;
        });
        if (!u) continue;
        await afterCommit(this.manager, () => Notifier.getInstance().notify({
          type: NotificationTypes.UserAccountExpired,
          userId: u.id,
          params: new UserAccountExpiredOptions(u.expiryDate!),
        }));
        results.push(u);
      } catch (error) {
        this.logger.error('user_expiry.deactivate.failed', { userId: id }, error);
      }
    }
    return results;
  }

  /**
   * Sends a near-expiration notification to all active local users whose account
   * will expire within 30 days from now.
   * Only notifies accounts of local user types ({@link LocalUserTypes}) that are
   * currently active, not deleted, and have an expiryDate set.
   *
   * The `expiryNotificationSent` flag is persisted before dispatching the
   * notification: at-most-once delivery. If mail dispatch fails after the flag
   * is saved, the user is not re-notified on the next run -- this is preferable
   * to spamming users on repeated transient failures.
   * Users who no longer match once they are locked, for example because their
   * account was extended or became inactive in the meantime, are skipped.
   * @returns The list of users for which both the flag was persisted and the
   *   notification was dispatched successfully.
   */
  public async notifyNearExpirationUsers(): Promise<User[]> {
    const now = new Date();
    const thirtyDaysFromNow = new Date(now);
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

    const expiryDate = And(Not(IsNull()), MoreThan(now), LessThanOrEqual(thirtyDaysFromNow));

    const nearExpiration = await this.manager.find(User, {
      where: {
        ...UserService.getOptions({ active: true, type: LocalUserTypes }).where as FindOptionsWhere<User>,
        expiryNotificationSent: false,
        expiryDate,
      },
    });

    const results: User[] = [];
    for (const { id } of nearExpiration) {
      try {
        const u = await runInTransactionWithLockedUsers(this.manager, [id], async (manager) => {
          const current = await manager.findOne(User, {
            where: {
              ...UserService.getOptions({ id, active: true, type: LocalUserTypes }).where as FindOptionsWhere<User>,
              expiryNotificationSent: false,
              expiryDate,
            },
          });
          if (!current) return undefined;
          current.expiryNotificationSent = true;
          await manager.save(User, current);
          await new AuditService(manager).log(SystemActor.USER_EXPIRY, {
            action: AuditAction.USER_UPDATE,
            entityType: AuditEntityType.USER,
            entityId: id,
            changes: { expiryNotificationSent: { before: false, after: true } },
          });
          return current;
        });
        if (!u) continue;
        await afterCommit(this.manager, () => Notifier.getInstance().notify({
          type: NotificationTypes.UserNearExpiration,
          userId: u.id,
          params: new UserNearExpirationOptions(u.expiryDate!),
        }));
        results.push(u);
      } catch (error) {
        this.logger.error('user_expiry.notify_near_expiration.failed', { userId: id }, error);
      }
    }
    return results;
  }
}
