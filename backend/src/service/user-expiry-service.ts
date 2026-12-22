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
import WithManager, { runInTransaction } from '../database/with-manager';
import { And, FindOptionsWhere, IsNull, LessThanOrEqual, MoreThan, Not } from 'typeorm';
import Notifier from '../notifications/notifier';
import { NotificationTypes } from '../notifications/notification-types';
import { UserAccountExpiredOptions, UserNearExpirationOptions } from '../notifications/notification-options';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import { getConfiguredLogger } from '../helpers/logging';
import { afterCommit } from '../subscriber/after-commit-subscriber';

/**
 * This is the module page of the user-expiry-service.
 *
 * @module users
 *
 */

export default class UserExpiryService extends WithManager {
  private logger = getConfiguredLogger('UserExpiryService');

  /**
   * Sets all local users whose `expiryDate` is in the past to inactive.
   * Only affects accounts of local user types ({@link LocalUserTypes}) that are
   * currently active, not deleted, and have an expiryDate set.
   * Sends an account expired notification to each deactivated user after the
   * deactivation commits, so a rolled-back transaction never emails the user.
   * @returns The list of users that were set to inactive.
   */
  public async deactivateExpiredUsers(): Promise<User[]> {
    const now = new Date();
    const toDeactivate = await this.manager.find(User, {
      where: {
        ...UserService.getOptions({ active: true, type: LocalUserTypes }).where as FindOptionsWhere<User>,
        expiryDate: And(Not(IsNull()), LessThanOrEqual(now)),
      },
    });

    const results: User[] = [];
    for (const u of toDeactivate) {
      try {
        await runInTransaction(this.manager, async (manager) => {
          u.active = false;
          await manager.save(User, u);
          await new AuditService(manager).log(SystemActor.USER_EXPIRY, {
            action: AuditAction.USER_UPDATE,
            entityType: AuditEntityType.USER,
            entityId: u.id,
            changes: { active: { before: true, after: false } },
          });
        });
        await afterCommit(this.manager, () => Notifier.getInstance().notify({
          type: NotificationTypes.UserAccountExpired,
          userId: u.id,
          params: new UserAccountExpiredOptions(u.expiryDate!),
        }));
        results.push(u);
      } catch (error) {
        this.logger.error('user_expiry.deactivate.failed', { userId: u.id }, error);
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
   * @returns The list of users for which both the flag was persisted and the
   *   notification was dispatched successfully.
   */
  public async notifyNearExpirationUsers(): Promise<User[]> {
    const now = new Date();
    const thirtyDaysFromNow = new Date(now);
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

    const nearExpiration = await this.manager.find(User, {
      where: {
        ...UserService.getOptions({ active: true, type: LocalUserTypes }).where as FindOptionsWhere<User>,
        expiryNotificationSent: false,
        expiryDate: And(Not(IsNull()), MoreThan(now), LessThanOrEqual(thirtyDaysFromNow)),
      },
    });

    const results: User[] = [];
    for (const u of nearExpiration) {
      try {
        const changes = AuditService.diff(
          { expiryNotificationSent: u.expiryNotificationSent },
          { expiryNotificationSent: true },
        );
        await runInTransaction(this.manager, async (manager) => {
          u.expiryNotificationSent = true;
          await manager.save(User, u);
          await new AuditService(manager).log(SystemActor.USER_EXPIRY, {
            action: AuditAction.USER_UPDATE,
            entityType: AuditEntityType.USER,
            entityId: u.id,
            changes,
          });
        });
        await afterCommit(this.manager, () => Notifier.getInstance().notify({
          type: NotificationTypes.UserNearExpiration,
          userId: u.id,
          params: new UserNearExpirationOptions(u.expiryDate!),
        }));
        results.push(u);
      } catch (error) {
        this.logger.error('user_expiry.notify_near_expiration.failed', { userId: u.id }, error);
      }
    }
    return results;
  }
}
