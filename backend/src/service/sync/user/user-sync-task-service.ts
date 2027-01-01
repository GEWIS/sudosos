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

import { IsNull, LessThan, Not } from 'typeorm';
import WithManager, { runInSerialTransaction } from '../../../database/with-manager';
import { AuditAction, AuditEntityType, SystemActor } from '../../../entity/audit/audit-log-entry';
import Task, { TaskProgress, TaskStatus, TaskType } from '../../../entity/task';
import User from '../../../entity/user/user';
import { ConfigurationError, ConflictError, InvalidInputError, NotFoundError } from '../../../errors';
import { PaginationParameters } from '../../../helpers/pagination';
import RoleManager from '../../../rbac/role-manager';
import AuditService from '../../audit-service';
import TaskService, { Completion } from '../../task-service';
import UserService from '../../user-service';
import { SyncResults } from '../sync-manager';
import UserSyncManager from './user-sync-manager';
import UserSyncServiceFactory, { UserSyncServiceType } from './user-sync-service-factory';

const RESULT_LIFETIME = 24 * 60 * 60 * 1000;
const outcomes = ['failed', 'skipped', 'passed'] as const;
type Outcome = typeof outcomes[number];

/** Stored on a nightly sync that a rate limit kept from checking every user. */
interface NightlyResult {
  /** The id of the first user that was not checked. */
  startAt: number;
}

function counts(results: SyncResults<User>): TaskProgress {
  const { passed, failed, skipped, unchecked } = results;
  return {
    passed: passed.length, failed: failed.length, skipped: skipped.length,
    total: passed.length + failed.length + skipped.length,
    unchecked: unchecked.length,
  };
}

export default class UserSyncTaskService extends WithManager {
  private schedule(type: TaskType, filter: UserSyncServiceType[], actor?: User): Promise<Task> {
    const available = new UserSyncServiceFactory().getAvailableServices();
    const sources = Object.values(UserSyncServiceType).filter((source) =>
      available[source] && (!filter.length || filter.includes(source)));
    if (sources.length && filter.length && sources.length !== filter.length) {
      throw new ConfigurationError('A selected sync source is unavailable.');
    }
    if (!sources.length) {
      throw new ConfigurationError('No sync services are available. Check environment configuration.');
    }
    return new TaskService(this.manager).enqueue(type, JSON.stringify(sources), { reservation: type, actor });
  }

  public preview(filter: UserSyncServiceType[], actor: User): Promise<Task> {
    return this.schedule(TaskType.UserSyncPreview, filter, actor);
  }

  public nightly(): Promise<Task> {
    return this.schedule(TaskType.NightlyUserSync, []);
  }

  /**
   * Where the next nightly sync starts. A failed sync stores nothing, so only completed ones count.
   * @returns `undefined` when the last completed sync checked every user.
   */
  private async getNightlyStart(): Promise<number | undefined> {
    const last = await this.manager.createQueryBuilder(Task, 'task').addSelect('task.result')
      .where({ type: TaskType.NightlyUserSync, status: TaskStatus.Completed })
      .orderBy('task.id', 'DESC').getOne();
    if (!last?.result) return undefined;
    const { startAt }: NightlyResult = JSON.parse(last.result);
    return startAt;
  }

  /** The trusted task type determines the mode. The payload only selects sources. */
  public async execute(claim: Task, signal: AbortSignal): Promise<Completion> {
    if (claim.type !== TaskType.UserSyncPreview && claim.type !== TaskType.NightlyUserSync) {
      throw new ConfigurationError('Unsupported sync task.');
    }
    const serviceFilter: UserSyncServiceType[] = JSON.parse(claim.payload);
    const services = new UserSyncServiceFactory().createSyncServices({
      roleManager: await new RoleManager().initialize(), serviceFilter, manager: this.manager,
    });
    if (!serviceFilter.length || services.length !== serviceFilter.length) {
      throw new ConfigurationError('A scheduled sync source is unavailable.');
    }

    const tasks = new TaskService(this.manager);
    const sync = new UserSyncManager(services);
    let nextReport = 0;
    const report = async (result: SyncResults<User>, total: number) => {
      if (signal.aborted) throw new ConflictError('Lost sync lease.');
      if (Date.now() < nextReport) return;
      if (!await tasks.renew(claim, { ...counts(result), total })) throw new ConflictError('Lost sync lease.');
      nextReport = Date.now() + 2500;
    };
    const preview = claim.type === TaskType.UserSyncPreview;
    const results = preview ? await sync.runDry(report) : await sync.run(false, report, await this.getNightlyStart());
    return async (_manager, task) => {
      task.progress = counts(results);
      if (preview) {
        task.result = JSON.stringify(Object.fromEntries(
          outcomes.map((outcome) => [outcome, results[outcome].map(({ id }) => id)]),
        ));
      } else if (results.unchecked.length) {
        const result: NightlyResult = { startAt: results.unchecked[0].id };
        task.result = JSON.stringify(result);
      }
    };
  }

  /** Only the preview endpoint may resolve stored outcome IDs into current user details. */
  public async getPreview(id: number, { skip, take }: Required<PaginationParameters>, filter?: unknown) {
    const groups = outcomes.filter((name) => filter === undefined || name === filter);
    if (!groups.length) throw new InvalidInputError('Invalid outcome.');
    const task = await this.manager.createQueryBuilder(Task, 'task').addSelect('task.result')
      .where({ id, type: TaskType.UserSyncPreview }).getOne();
    if (!task || (task.status === TaskStatus.Completed
      && (!task.result || task.finishedAt.getTime() < Date.now() - RESULT_LIFETIME))) {
      throw new NotFoundError('Sync preview not found or expired.');
    }
    if (!task.result) return { task, count: 0, records: [] };
    const results: Record<Outcome, number[]> = JSON.parse(task.result);
    const page: { id: number, outcome: Outcome }[] = [];
    let count = 0;
    for (const outcome of groups) {
      const ids = results[outcome];
      const start = Math.max(0, skip - count);
      for (const userId of ids.slice(start, start + take - page.length)) page.push({ id: userId, outcome });
      count += ids.length;
    }
    const users = page.length ? await this.manager.find(User, {
      ...UserService.getOptions({ id: page.map((row) => row.id) }),
      select: { id: true, firstName: true, lastName: true, type: true },
      relations: {},
    }) : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    return { task, count, records: page.map((row) => ({ ...row, user: byId.get(row.id) })) };
  }

  public async expirePreviews(): Promise<void> {
    const expired = {
      type: TaskType.UserSyncPreview, finishedAt: LessThan(new Date(Date.now() - RESULT_LIFETIME)), result: Not(IsNull()),
    };
    await runInSerialTransaction(this.manager, async (manager) => {
      const { affected } = await manager.update(Task, expired, { result: null });
      if (affected) await new AuditService(manager).log(SystemActor.TASK_QUEUE, {
        action: AuditAction.TASK_EXPIRE, entityType: AuditEntityType.TASK, changes: { count: affected },
      });
    });
  }
}
