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
import { RequestWithToken } from '../middleware/token-middleware';
import BaseController from './base-controller';
import Policy from './policy';
import { UserSyncServiceType } from '../service/sync/user/user-sync-service-factory';
import UserSyncTaskService from '../service/sync/user/user-sync-task-service';
import TaskService from '../service/task-service';
import { ConfigurationError, ConflictError, InvalidInputError, NotFoundError } from '../errors';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { SyncErrorResponse, TaskErrorResponse, sendError } from './response/error-response';
import { UserSyncResponse } from './response/sync-response';

export default class SyncController extends BaseController {
  public getPolicy(): Policy {
    const policy = async (req: RequestWithToken) => this.roleManager.can(req.token.roles, 'update', 'all', 'User', ['*']);
    return {
      '/users': { POST: { policy, handler: this.startUserSyncPreview } },
      '/users/:id': { GET: { policy, handler: this.getUserSyncResults } },
    };
  }

  /**
   * POST /sync/users
   * @summary Start a read-only user sync preview
   * @description Poll the URL in Location until the task completes or fails. Only the scheduled job applies changes.
   * @operationId startUserSyncPreview
   * @tags sync - Operations of the sync controller
   * @security JWT
   * @param {Array<string>} service.query - enum:ldap,gewisdb - Sources to preview, defaulting to all configured sources
   * @return {TaskResponse} 202 - Queued preview
   * @return {SyncErrorResponse} 400 - Invalid or unavailable sources
   * @return {TokenErrorResponse} 401 - Authentication required
   * @return {SyncForbiddenErrorResponse} 403 - Access denied
   * @return {SyncErrorResponse} 409 - A preview is already running
   */
  public async startUserSyncPreview(req: RequestWithToken, res: Response): Promise<void> {
    const { service = [] } = req.query;
    const sources = new Set<UserSyncServiceType>();
    for (const raw of Array.isArray(service) ? service : [service]) {
      const source = Object.values(UserSyncServiceType).find((type) => typeof raw === 'string' && type === raw.toLowerCase());
      if (!source) {
        sendError<SyncErrorResponse>(res, 400, 'INVALID_SERVICE', 'Invalid service: ' + String(raw) + '.');
        return;
      }
      sources.add(source);
    }

    try {
      const task = await new UserSyncTaskService().preview([...sources], req.token.user);
      res.location(`${req.baseUrl}/users/${task.id}`).status(202).json(TaskService.asTaskResponse(task));
    } catch (error) {
      if (error instanceof ConfigurationError) sendError<SyncErrorResponse>(res, 400, 'NO_SYNC_SERVICES', error.message);
      else if (error instanceof ConflictError) {
        sendError<SyncErrorResponse>(res, 409, 'SYNC_ALREADY_RUNNING', 'A preview is already running.');
      } else throw error;
    }
  }

  /**
   * GET /sync/users/{id}
   * @summary Poll a user sync preview and read its results for 24 hours after completion
   * @operationId getUserSyncResults
   * @tags sync - Operations of the sync controller
   * @security JWT
   * @param {integer} id.path.required - Preview task id
   * @param {string} outcome.query - enum:passed,failed,skipped - Return only users with this outcome
   * @param {integer} take.query - Page size
   * @param {integer} skip.query - Number of outcomes to skip
   * @return {UserSyncResponse} 200 - Task with progress and available outcomes
   * @return {TaskErrorResponse} 400 - Invalid id or pagination
   * @return {TokenErrorResponse} 401 - Authentication required
   * @return {SyncForbiddenErrorResponse} 403 - Access denied
   * @return {TaskErrorResponse} 404 - Unknown or expired preview
   */
  public async getUserSyncResults(req: RequestWithToken, res: Response): Promise<void> {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1 || String(id) !== req.params.id) {
      sendError<TaskErrorResponse>(res, 400, 'INVALID_TASK_ID', 'Invalid task id.');
      return;
    }
    try {
      const pagination = parseRequestPagination(req);
      const { task, records, count } = await new UserSyncTaskService().getPreview(id, pagination, req.query.outcome);
      const response: UserSyncResponse = {
        task: TaskService.asTaskResponse(task),
        ...toResponse(records.map(({ id: userId, outcome, user }) => ({
          id: userId, outcome, firstName: user?.firstName, lastName: user?.lastName, type: user?.type,
        })), count, pagination),
      };
      res.set('Cache-Control', 'no-store').json(response);
    } catch (error) {
      if (error instanceof InvalidInputError) sendError<TaskErrorResponse>(res, 400, 'INVALID_FILTER', error.message);
      else if (error instanceof NotFoundError) sendError<TaskErrorResponse>(res, 404, 'TASK_NOT_FOUND', error.message);
      else throw error;
    }
  }
}
