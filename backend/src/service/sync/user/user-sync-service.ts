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
 * This is the module page of the abstract sync-service.
 *
 * @module internal/user-user-service
 */

import User, { UserType } from '../../../entity/user/user';
import { SyncService } from '../sync-service';
import UserService from '../../user-service';
import AuditService from '../../audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../../../entity/audit/audit-log-entry';
import { runInTransactionWithLockedUsers } from '../../../helpers/lock-users';

/**
 * UserSyncService interface.
 *
 * Specific sync service for users.
 */
export abstract class UserSyncService extends SyncService<User> {

  targets: UserType[];

  guard(user: User): Promise<boolean> {
    return Promise.resolve(this.targets.includes(user.type));
  }

  protected abstract sync(user: User, isDryRun?: boolean): Promise<boolean>;

  abstract down(user: User, isDryRun?: boolean): Promise<void>;

  /**
   * Close a user account and record the change, locking the user for the work.
   * Open deposits must already have been resolved outside this transaction.
   * @param user - The user to close.
   * @param deleted - Whether to delete the user instead of only deactivating them.
   * @param actor - The system part that closed the account, recorded in the audit log.
   * @param resolvedDepositIds - Open deposits resolved before this call.
   */
  protected async closeUser(
    user: User,
    deleted: boolean,
    actor: SystemActor,
    resolvedDepositIds: number[] = [],
  ): Promise<User | undefined> {
    return runInTransactionWithLockedUsers(this.manager, [user.id], async (manager) => {
      const stored = await manager.findOne(User, UserService.getOptions({ id: user.id, allowDeleted: true }));
      if (!stored) return undefined;

      const before = { active: stored.active, canGoIntoDebt: stored.canGoIntoDebt };
      const closed = await new UserService(manager).closeUser(user.id, actor, deleted, resolvedDepositIds);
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
      return closed;
    });
  }
}
