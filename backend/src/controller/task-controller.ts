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

import { Response } from 'express';
import BaseController from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { TaskStatus } from '../entity/task';
import { ConflictError, InvalidInputError, NotFoundError } from '../errors';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import TaskService from '../service/task-service';
import { sendError, TaskErrorResponse } from './response/error-response';

export default class TaskController extends BaseController {
  public getPolicy(): Policy {
    const read = async (req: RequestWithToken) => this.roleManager.can(req.token.roles, 'get', 'all', 'Task', ['*']);
    return {
      '/': { GET: { policy: read, handler: this.list.bind(this) } },
      '/stats': { GET: { policy: read, handler: this.stats } },
      '/:id': { GET: { policy: read, handler: this.get.bind(this) } },
      '/:id/retry': {
        POST: {
          policy: async (req) => await read(req) && this.roleManager.can(req.token.roles, 'retry', 'all', 'Task', ['*']),
          handler: this.retry.bind(this),
        },
      },
    };
  }

  /**
   * GET /tasks
   * @summary List background tasks newest first
   * @operationId listTasks
   * @tags tasks - Background tasks
   * @security JWT
   * @param {Array<string>} status.query - enum:pending,processing,completed,failed - Match any of these states
   * @param {string} type.query - Exact handler name
   * @param {integer} take.query - Page size
   * @param {integer} skip.query - Number of records to skip
   * @return {PaginatedTaskResponse} 200 - Matching tasks
   * @return {TaskErrorResponse} 400 - Invalid filter or pagination
   */
  public async list(req: RequestWithToken, res: Response): Promise<void> {
    try {
      const pagination = parseRequestPagination(req);
      const { type, status } = req.query;
      const statuses = status === undefined ? undefined : [status].flat();
      if ((type !== undefined && (typeof type !== 'string' || !type.trim() || type.length > 64))
        || statuses?.some((value) => !Object.values(TaskStatus).includes(value as TaskStatus))) {
        throw new InvalidInputError('Invalid task type or status.');
      }
      const [tasks, count] = await new TaskService().list({
        type: type as string, status: statuses as TaskStatus[],
      }, pagination);
      const includeRecipient = await this.canReadUsers(req);
      const records = tasks.map((task) => TaskService.asTaskResponse(task, { includeRecipient }));
      res.json(toResponse(records, count, pagination));
    } catch (error) {
      if (!(error instanceof InvalidInputError)) throw error;
      sendError<TaskErrorResponse>(res, 400, 'INVALID_FILTER', error.message);
    }
  }

  /**
   * GET /tasks/stats
   * @summary Count all tasks by state
   * @operationId getTaskStats
   * @tags tasks - Background tasks
   * @security JWT
   * @return {TaskStatsResponse} 200 - Counts across all handlers
   */
  public async stats(_req: RequestWithToken, res: Response): Promise<void> {
    res.json(await new TaskService().stats());
  }

  /**
   * GET /tasks/{id}
   * @summary Inspect a background task
   * @operationId getTask
   * @tags tasks - Background tasks
   * @security JWT
   * @param {integer} id.path.required - Task id
   * @return {TaskResponse} 200 - Task metadata
   * @return {TaskErrorResponse} 400 - Invalid id
   * @return {TaskErrorResponse} 404 - Task not found
   */
  public async get(req: RequestWithToken, res: Response): Promise<void> {
    await this.byId(req, res, false);
  }

  /**
   * POST /tasks/{id}/retry
   * @summary Schedule a failed task for another attempt
   * @operationId retryTask
   * @tags tasks - Background tasks
   * @security JWT
   * @param {integer} id.path.required - Task id
   * @return {TaskResponse} 200 - Pending task
   * @return {TaskErrorResponse} 400 - Invalid id
   * @return {TaskErrorResponse} 404 - Task not found
   * @return {TaskErrorResponse} 409 - Task cannot be retried
   */
  public async retry(req: RequestWithToken, res: Response): Promise<void> {
    await this.byId(req, res, true);
  }

  private canReadUsers(req: RequestWithToken): Promise<boolean> {
    return this.roleManager.can(req.token.roles, 'get', 'all', 'User', ['id', 'firstName', 'lastName']);
  }

  private async byId(req: RequestWithToken, res: Response, retry: boolean): Promise<void> {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1 || String(id) !== req.params.id) {
      sendError<TaskErrorResponse>(res, 400, 'INVALID_TASK_ID', 'Invalid task id.');
      return;
    }
    try {
      const service = new TaskService();
      const task = retry ? await service.retry(id, req.token.user) : await service.get(id);
      res.json(TaskService.asTaskResponse(task, { includeRecipient: await this.canReadUsers(req) }));
    } catch (error) {
      if (error instanceof NotFoundError) sendError<TaskErrorResponse>(res, 404, 'TASK_NOT_FOUND', error.message);
      else if (error instanceof ConflictError) sendError<TaskErrorResponse>(res, 409, 'TASK_NOT_RETRYABLE', error.message);
      else throw error;
    }
  }
}
