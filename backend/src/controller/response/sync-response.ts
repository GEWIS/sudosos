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

import { z } from 'zod';
import { UserType } from '../../entity/user/user';

export const UserSyncResultUser = z.object({
  id: z.int().meta({ description: 'The ID of the user' }),
  firstName: z.string().meta({ description: 'The first name of the user' }),
  lastName: z.string().meta({ description: 'The last name of the user' }),
  type: z.enum(UserType).meta({ description: 'The type of the user' }),
}).meta({ id: 'UserSyncResultUser' });
export type UserSyncResultUser = z.infer<typeof UserSyncResultUser>;

export const UserSyncUsersResponse = z.object({
  passed: z.array(UserSyncResultUser).meta({ description: 'Users that passed the sync' }),
  failed: z.array(UserSyncResultUser).meta({ description: 'Users that failed the sync' }),
  skipped: z.array(UserSyncResultUser).meta({ description: 'Users that were skipped by the sync' }),
}).meta({ id: 'UserSyncUsersResponse' });
export type UserSyncUsersResponse = z.infer<typeof UserSyncUsersResponse>;

export const UserSyncResponse = z.object({
  users: UserSyncUsersResponse.meta({ description: 'Dry-run sync results grouped by outcome' }),
}).meta({ id: 'UserSyncResponse' });
export type UserSyncResponse = z.infer<typeof UserSyncResponse>;
