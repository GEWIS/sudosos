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
 * @module internal/user-user-service
 */

import User, { UserType } from '../../../entity/user/user';
import { SyncService } from '../sync-service';
import UserService from '../../user-service';
import AuditService from '../../audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../../../entity/audit/audit-log-entry';
import { runInTransactionWithLockedUsers } from '../../../helpers/lock-users';
import { getConfiguredLogger } from '../../../helpers/logging';
import { OpenDepositsError } from '../../../errors';

/** An account that a sync closed. */
interface ClosedUser {
  user: User;
  /** Whether the account was active until then, read with the user locked. */
  wasActive: boolean;
}

export abstract class UserSyncService extends SyncService<User> {

  // A stalled directory call would otherwise keep renewing the task lease indefinitely.
  static readonly REQUEST_TIMEOUT_MS = 30_000;

  targets: UserType[];

  protected logger = getConfiguredLogger('UserSyncService');

  guard(user: User): Promise<boolean> {
    return Promise.resolve(this.targets.includes(user.type));
  }

  protected abstract sync(user: User, isDryRun?: boolean): Promise<boolean>;

  abstract down(user: User, isDryRun?: boolean): Promise<void>;

  /**
   * Closes a user account and records the change. When an open deposit or payment link blocks
   * deletion, the account is only deactivated, so it cannot keep being used while that settles.
   * @param user - The user to close.
   * @param shouldDelete - Whether to delete the user instead of only deactivating them.
   * @param actor - The system part that closed the account, recorded in the audit log.
   * @returns The closed user, or undefined when they no longer exist.
   */
  protected async closeOrDeactivateUser(
    user: User, shouldDelete: boolean, actor: SystemActor,
  ): Promise<ClosedUser | undefined> {
    if (!shouldDelete) return this.closeUser(user, false, actor);
    try {
      const resolvedIntentIds = await new UserService(this.manager).resolveOpenDeposits(user.id);
      return await this.closeUser(user, true, actor, resolvedIntentIds);
    } catch (e) {
      if (!(e instanceof OpenDepositsError)) throw e;
      this.logger.warn('user_sync.down.open_deposits', { id: user.id, paymentIntentIds: e.paymentIntentIds });
      return this.closeUser(user, false, actor);
    }
  }

  /**
   * Closes a user account and records the change, locking the user for the work.
   * Open deposits must already have been resolved outside this transaction.
   * @param user - The user to close.
   * @param deleted - Whether to delete the user instead of only deactivating them.
   * @param actor - The system part that closed the account, recorded in the audit log.
   * @param resolvedIntentIds - Open payment intents resolved before this call.
   * @returns The closed user, or undefined when they no longer exist.
   */
  protected async closeUser(
    user: User,
    deleted: boolean,
    actor: SystemActor,
    resolvedIntentIds: number[] = [],
  ): Promise<ClosedUser | undefined> {
    return runInTransactionWithLockedUsers(this.manager, [user.id], async (manager) => {
      const stored = await manager.findOne(User, UserService.getOptions({ id: user.id, allowDeleted: true }));
      if (!stored) return undefined;

      const before = { active: stored.active, canGoIntoDebt: stored.canGoIntoDebt };
      const closed = await new UserService(manager).closeUser(user.id, actor, deleted, resolvedIntentIds);
      if (!closed) return undefined;

      const audit = new AuditService(manager);
      if (closed.deleted && !stored.deleted) {
        await audit.log(actor, {
          action: AuditAction.USER_DELETE,
          entityType: AuditEntityType.USER,
          entityId: closed.id,
          changes: { type: UserType[closed.type] },
        });
      } else {
        const changes = AuditService.diff(before, {
          active: closed.active,
          canGoIntoDebt: closed.canGoIntoDebt,
        });
        if (changes) {
          await audit.log(actor, {
            action: AuditAction.USER_UPDATE,
            entityType: AuditEntityType.USER,
            entityId: closed.id,
            changes,
          });
        }
      }
      return { user: closed, wasActive: before.active };
    });
  }
}
