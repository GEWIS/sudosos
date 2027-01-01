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

import { randomUUID } from 'node:crypto';
import { EntityManager, In, LessThanOrEqual } from 'typeorm';
import Config from '../config';
import WithManager, { runInSerialTransaction } from '../database/with-manager';
import Task, { TaskNotification, TaskProgress, TaskStatus, TaskType } from '../entity/task';
import User from '../entity/user/user';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import { ConflictError, InvariantViolationError, NotFoundError } from '../errors';
import { isUniqueViolation } from '../helpers/database';
import { PaginationParameters } from '../helpers/pagination';
import { afterCommit } from '../subscriber/after-commit-subscriber';
import { TaskResponse, TaskStatsResponse } from '../controller/response/task-response';
import AuditService, { AuditActor } from './audit-service';
import UserService from './user-service';
import WebSocketService from './websocket-service';

const MAX_ATTEMPTS = 5;
export const LEASE_MS = 60_000;

export type Completion = (manager: EntityManager, task: Task) => Promise<void>;

export default class TaskService extends WithManager {
  /**
   * @param task - The task, with its recipient loaded when `includeRecipient` is set.
   * @param options.includeRecipient - Only for a caller who may read all users. Live updates go to
   * everyone who may read tasks, so they leave it out.
   */
  public static asTaskResponse(
    task: Task, { includeRecipient = false }: { includeRecipient?: boolean } = {},
  ): TaskResponse {
    return {
      id: task.id,
      version: task.version,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
      type: task.type,
      status: task.status,
      attempts: task.attempts,
      maxAttempts: MAX_ATTEMPTS,
      nextAttemptAt: task.status === TaskStatus.Pending ? task.availableAt.toISOString() : undefined,
      startedAt: task.startedAt?.toISOString(),
      finishedAt: task.finishedAt?.toISOString(),
      lastError: task.lastError ?? undefined,
      retryable: task.status === TaskStatus.Failed && task.type === TaskType.SendNotification,
      progress: task.progress ?? undefined,
      notification: task.notificationType ? {
        type: task.notificationType,
        channel: task.notificationChannel,
        recipient: includeRecipient && task.recipient
          ? UserService.asBaseUserResponse(task.recipient, false) : undefined,
      } : undefined,
    };
  }

  public async list(
    { type, status }: { type?: string, status?: TaskStatus[] }, pagination: PaginationParameters,
  ): Promise<[Task[], number]> {
    const where = { type: type as TaskType, status: status && In(status) };
    if (pagination.take === 0) return [[], await this.manager.countBy(Task, where)];
    return this.manager.findAndCount(Task, {
      where,
      relations: { recipient: true },
      order: { id: 'DESC' },
      ...pagination,
    });
  }

  public async stats(): Promise<TaskStatsResponse> {
    const rows = await this.manager.createQueryBuilder(Task, 'task')
      .select('task.status', 'status').addSelect('COUNT(*)', 'count')
      .groupBy('task.status').getRawMany<{ status: TaskStatus, count: string }>();
    const totals = { pending: 0, processing: 0, completed: 0, failed: 0 };
    for (const row of rows) totals[row.status] = Number(row.count);
    return totals;
  }

  public async get(id: number): Promise<Task> {
    const task = await this.manager.findOne(Task, { where: { id }, relations: { recipient: true } });
    if (!task) throw new NotFoundError('Task not found.');
    return task;
  }

  private static async persist(
    manager: EntityManager, task: Task, action: AuditAction, actor: AuditActor = SystemActor.TASK_QUEUE,
  ): Promise<Task> {
    await manager.save(Task, task);
    await new AuditService(manager).log(actor, {
      action, entityType: AuditEntityType.TASK, entityId: task.id,
      changes: { status: task.status, attempts: task.attempts },
    });
    if (action !== AuditAction.TASK_RENEW || task.progress) {
      const response = TaskService.asTaskResponse(task);
      await afterCommit(manager, () => WebSocketService.emitTaskUpdated(response));
    }
    return task;
  }

  public enqueue(
    type: TaskType, payload: string, { reservation, actor, notification }: {
      reservation?: string, actor?: AuditActor, notification?: TaskNotification,
    } = {},
  ): Promise<Task> {
    return runInSerialTransaction(this.manager, async (manager) => {
      const task = manager.create(Task, {
        type, payload, reservation, status: TaskStatus.Pending, attempts: 0, availableAt: new Date(),
        notificationType: notification?.type,
        notificationChannel: notification?.channel,
        recipientId: notification?.recipientId,
      });
      try {
        return await TaskService.persist(manager, task, AuditAction.TASK_ENQUEUE, actor);
      } catch (error) {
        // TypeORM includes the payload in query errors. Keep it out of caller logs.
        if (reservation && isUniqueViolation(error)) throw new ConflictError('Task already reserved.');
        throw new InvariantViolationError('Could not enqueue task.');
      }
    });
  }

  private static lock(manager: EntityManager, id: number): Promise<Task | null> {
    const query = manager.createQueryBuilder(Task, 'task')
      .addSelect('task.lease')
      .where('task.id = :id', { id });
    if (!Config.get().database.isSqlite) query.setLock('pessimistic_write');
    return query.getOne();
  }

  public retry(id: number, actor: User): Promise<Task> {
    return runInSerialTransaction(this.manager, async (manager) => {
      const task = await TaskService.lock(manager, id);
      if (!task) throw new NotFoundError('Task not found.');
      if (task.status !== TaskStatus.Failed) throw new ConflictError('Only failed tasks can be retried.');
      if (task.type !== TaskType.SendNotification) throw new ConflictError('Sync tasks require a new run.');
      task.status = TaskStatus.Pending;
      task.attempts = 0;
      task.availableAt = new Date();
      task.startedAt = null;
      task.finishedAt = null;
      task.lastError = null;
      await TaskService.persist(manager, task, AuditAction.TASK_RETRY, actor);
      if (task.recipientId) {
        task.recipient = await manager.findOne(User, UserService.getOptions({
          id: task.recipientId, allowDeleted: true, allowPos: true,
        }));
      }
      return task;
    });
  }

  private static fail(task: Task, reason: Task['lastError']): void {
    task.lastError = reason;
    task.lease = null;
    if (task.attempts >= MAX_ATTEMPTS) {
      task.status = TaskStatus.Failed;
      task.finishedAt = new Date();
      task.availableAt = null;
      if (task.type !== TaskType.SendNotification) {
        task.reservation = null;
        task.payload = null;
      }
    } else {
      task.status = TaskStatus.Pending;
      task.availableAt = new Date(Date.now() + 1000 * 2 ** task.attempts);
    }
  }

  /** An expired lease uses up its attempt even if the worker crashed before reporting failure. */
  public async claim(): Promise<Task | null> {
    const candidate = await this.manager.findOne(Task, {
      select: { id: true },
      where: {
        status: In([TaskStatus.Pending, TaskStatus.Processing]), availableAt: LessThanOrEqual(new Date()),
      },
      order: { availableAt: 'ASC', id: 'ASC' },
    });
    if (!candidate) return null;

    return runInSerialTransaction(this.manager, async (manager) => {
      // Only lock the selected row. A competing worker may have changed it during selection.
      const task = await TaskService.lock(manager, candidate.id);
      if (!task?.availableAt || task.availableAt.getTime() > Date.now()) return null;
      if (task.status === TaskStatus.Processing) {
        TaskService.fail(task, 'LEASE_EXPIRED');
        await TaskService.persist(manager, task, AuditAction.TASK_FAIL);
        return null;
      }
      if (task.status !== TaskStatus.Pending) return null;
      task.progress = null;
      task.lease = randomUUID();
      task.startedAt = new Date();
      task.availableAt = new Date(Date.now() + LEASE_MS);
      task.status = TaskStatus.Processing;
      task.attempts += 1;
      await TaskService.persist(manager, task, AuditAction.TASK_CLAIM);
      return manager.createQueryBuilder(Task, 'task').addSelect(['task.lease', 'task.payload'])
        .where('task.id = :id', { id: task.id }).getOneOrFail();
    });
  }

  /** A fresh token per attempt fences out late heartbeats and results, including after manual retry. */
  private withLease(claim: Task, change: (task: Task, manager: EntityManager) => Promise<Task>): Promise<boolean> {
    return runInSerialTransaction(this.manager, async (manager) => {
      const task = await TaskService.lock(manager, claim.id);
      if (task?.status !== TaskStatus.Processing || task.lease !== claim.lease
        || task.availableAt.getTime() <= Date.now()) return false;
      await change(task, manager);
      return true;
    });
  }

  public renew(claim: Task, progress?: TaskProgress): Promise<boolean> {
    return this.withLease(claim, async (task, manager) => {
      task.availableAt = new Date(Date.now() + LEASE_MS);
      if (progress) task.progress = progress;
      return TaskService.persist(manager, task, AuditAction.TASK_RENEW);
    });
  }

  public reject(claim: Task): Promise<boolean> {
    return this.withLease(claim, async (task, manager) => {
      TaskService.fail(task, task.type === TaskType.SendNotification ? 'DELIVERY_FAILED' : 'SYNC_FAILED');
      return TaskService.persist(manager, task, AuditAction.TASK_FAIL);
    });
  }

  public complete(claim: Task, onSuccess?: Completion): Promise<boolean> {
    return this.withLease(claim, async (task, manager) => {
      await onSuccess?.(manager, task);
      task.status = TaskStatus.Completed;
      task.finishedAt = new Date();
      task.lastError = null;
      task.availableAt = null;
      task.lease = null;
      task.payload = null;
      task.reservation = null;
      return TaskService.persist(manager, task, AuditAction.TASK_COMPLETE);
    });
  }
}
