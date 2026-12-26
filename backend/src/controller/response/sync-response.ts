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
 * This is the module page of the sync-response.
 *
 * @module internal/sync
 */

import { UserType } from '../../entity/user/user';

/**
 * @typedef {object} UserSyncResultUser
 * @property {integer} id.required - The ID of the user
 * @property {string} firstName.required - The first name of the user
 * @property {string} lastName.required - The last name of the user
 * @property {string} type.required - enum:MEMBER,ORGAN,LOCAL_USER,LOCAL_ADMIN,INVOICE,POINT_OF_SALE,INTEGRATION - The type of the user
 */
export interface UserSyncResultUser {
  id: number;
  firstName: string;
  lastName: string;
  type: UserType;
}

/**
 * @typedef {object} UserSyncUsersResponse
 * @property {Array<UserSyncResultUser>} passed.required - Users that passed the sync
 * @property {Array<UserSyncResultUser>} failed.required - Users that failed the sync
 * @property {Array<UserSyncResultUser>} skipped.required - Users that were skipped by the sync
 */
export interface UserSyncUsersResponse {
  passed: UserSyncResultUser[];
  failed: UserSyncResultUser[];
  skipped: UserSyncResultUser[];
}

/**
 * @typedef {object} UserSyncResponse
 * @property {UserSyncUsersResponse} users.required - Dry-run sync results grouped by outcome
 */
export interface UserSyncResponse {
  users: UserSyncUsersResponse;
}
