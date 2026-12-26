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

import { setTimeout as sleep } from 'node:timers/promises';
import Task, { TaskType } from '../entity/task';
import { getConfiguredLogger } from '../helpers/logging';
import Notifier from '../notifications';
import UserSyncTaskService from '../service/sync/user/user-sync-task-service';
import TaskService, { Completion, LEASE_MS } from '../service/task-service';

type Handler = (task: Task, signal: AbortSignal) => Promise<Completion>;

const sync: Handler = (task, signal) => new UserSyncTaskService().execute(task, signal);
const handlers: Record<TaskType, Handler> = {
  [TaskType.SendNotification]: (task) => Notifier.getInstance().deliver(task.payload),
  [TaskType.UserSyncPreview]: sync,
  [TaskType.NightlyUserSync]: sync,
};

export default class TaskRunner {
  private readonly logger = getConfiguredLogger('TaskRunner');

  private readonly stop = new AbortController();

  private worker?: Promise<void>;

  public constructor(private readonly service = new TaskService()) {}

  public start(concurrency = 5): void {
    this.worker ??= this.run(concurrency);
  }

  public async close(): Promise<void> {
    this.stop.abort();
    await this.worker;
  }

  /** Claim sequentially so idle slots on the same replica do not race for the same row. */
  private async run(concurrency: number): Promise<void> {
    const { signal } = this.stop;
    const active = new Set<Promise<void>>();
    while (!signal.aborted) {
      if (active.size >= concurrency) {
        await Promise.race(active);
        continue;
      }
      try {
        const task = await this.service.claim();
        if (task) {
          const work = this.handle(task)
            .catch(() => this.logger.error('task.worker.failed', { id: task.id }))
            .finally(() => active.delete(work));
          active.add(work);
          continue;
        }
      } catch {
        // Database errors can contain the query parameters, including password reset links.
        this.logger.error('task.claim.failed');
      }
      await sleep(1000, undefined, { signal }).catch(() => signal.aborted);
    }
    await Promise.all(active);
  }

  public async runOne(): Promise<boolean> {
    const task = await this.service.claim();
    if (!task) return false;
    await this.handle(task);
    return true;
  }

  private async handle(task: Task): Promise<void> {
    const lease = new AbortController();
    const heartbeat = setInterval(() => {
      void this.service.renew(task).then((owned) => {
        if (!owned) lease.abort();
      }).catch(() => {
        lease.abort();
        this.logger.error('task.renew.failed', { id: task.id });
      });
    }, LEASE_MS / 3);
    try {
      await this.execute(task, lease.signal);
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async execute(task: Task, signal: AbortSignal): Promise<void> {
    let onSuccess: Completion;
    try {
      onSuccess = await handlers[task.type](task, signal);
    } catch {
      this.logger.warn('task.handler.failed', { id: task.id, attempt: task.attempts });
      await this.service.reject(task);
      return;
    }
    // A failed commit leaves the lease to expire. Do not report it as a handler failure.
    await this.service.complete(task, onSuccess);
  }
}
