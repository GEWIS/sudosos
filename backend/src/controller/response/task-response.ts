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

import BaseResponse from './base-response';
import { TaskProgress, TaskStatus } from '../../entity/task';
import { PaginationResult } from '../../helpers/pagination';
import { BaseUserResponse } from './user-response';

/**
 * @typedef {object} TaskProgress
 * @property {integer} total.required - Number of targets
 * @property {integer} passed.required - Successful targets
 * @property {integer} failed.required - Failed targets
 * @property {integer} skipped.required - Skipped targets
 * @property {integer} unchecked.required - Targets that a rate-limited source could not check, also counted in one of the outcomes. The results are incomplete when this is not 0
 */

/**
 * @typedef {object} TaskNotificationResponse
 * @property {string} type.required - The type of notification
 * @property {string} channel.required - The channel it is sent through
 * @property {BaseUserResponse} recipient - The user it is for, with their current name. Absent for callers who cannot read all users
 */
export interface TaskNotificationResponse {
  type: string;
  channel: string;
  recipient?: BaseUserResponse;
}

/**
 * @typedef {allOf|BaseResponse} TaskResponse
 * @property {string} type.required - Registered handler
 * @property {string} status.required - enum:pending,processing,completed,failed - Current state
 * @property {integer} attempts.required - Attempts since enqueue or manual retry
 * @property {integer} maxAttempts.required - Automatic attempt limit
 * @property {string} nextAttemptAt - Earliest next attempt while pending
 * @property {string} startedAt - Start of the last attempt
 * @property {string} finishedAt - End of the final attempt
 * @property {TaskProgress} progress - Aggregate outcomes for a sync attempt
 * @property {TaskNotificationResponse} notification - What a notification task sends. Absent for other tasks
 * @property {boolean} retryable.required - Whether the state and handler allow manual retry
 * @property {string} lastError - enum:DELIVERY_FAILED,LEASE_EXPIRED,SYNC_FAILED - Last failure category
 */
export interface TaskResponse extends BaseResponse {
  type: string;
  status: TaskStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt?: string;
  startedAt?: string;
  finishedAt?: string;
  lastError?: string;
  progress?: TaskProgress;
  notification?: TaskNotificationResponse;
  retryable: boolean;
}

/**
 * @typedef {object} PaginatedTaskResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<TaskResponse>} records.required - Matching tasks
 */
export interface PaginatedTaskResponse {
  _pagination: PaginationResult;
  records: TaskResponse[];
}

/**
 * @typedef {object} TaskStatsResponse
 * @property {integer} pending.required - Waiting for a worker
 * @property {integer} processing.required - Claimed by a worker
 * @property {integer} completed.required - Successfully finished
 * @property {integer} failed.required - Exhausted automatic attempts
 */
export type TaskStatsResponse = Record<TaskStatus, number>;
