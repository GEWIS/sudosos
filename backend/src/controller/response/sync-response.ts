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

import { UserType } from '../../entity/user/user';
import { PaginationResult } from '../../helpers/pagination';
import { TaskResponse } from './task-response';

/**
 * @typedef {object} UserSyncResultUser
 * @property {integer} id.required - User id
 * @property {string} outcome.required - enum:passed,failed,skipped - Outcome for this user
 * @property {string} firstName - Current first name if the account is still available
 * @property {string} lastName - Current last name if the account is still available
 * @property {string} type - enum:MEMBER,ORGAN,LOCAL_USER,LOCAL_ADMIN,INVOICE,POINT_OF_SALE,INTEGRATION - Current account type
 */
export interface UserSyncResultUser {
  id: number;
  outcome: 'passed' | 'failed' | 'skipped';
  firstName?: string;
  lastName?: string;
  type?: UserType;
}

/**
 * @typedef {object} UserSyncResponse
 * @property {TaskResponse} task.required - Current state and progress
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<UserSyncResultUser>} records.required - Empty until completion, failures first
 */
export interface UserSyncResponse {
  task: TaskResponse;
  _pagination: PaginationResult;
  records: UserSyncResultUser[];
}
