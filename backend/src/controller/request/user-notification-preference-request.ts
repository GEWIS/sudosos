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
 * This is the module page of the user-notification-preference-request
 *
 * @module notifications
 */

import { z } from 'zod';

export interface UserNotificationPreferenceUpdateParams {
  userNotificationPreferenceId: number;
  enabled: boolean;
}

export const UserNotificationPreferenceUpdateRequest = z.object({
  userNotificationPreferenceId: z.int().optional().meta({ description: 'Optional for older clients. Must match the id in the path.' }),
  enabled: z.boolean().meta({ description: 'Whether the preference should be enabled or not' }),
}).meta({ id: 'UserNotificationPreferenceUpdateRequest' });
export type UserNotificationPreferenceUpdateRequest = z.infer<typeof UserNotificationPreferenceUpdateRequest>;

export interface UserNotificationPreferenceRequestParams {
  userId: number;
  type: string;
  channel: string;
  enabled?: boolean;
}

export const UserNotificationPreferenceRequest = z.object({
  userId: z.int().meta({ description: 'The user' }),
  type: z.string().meta({ description: 'The notification type code' }),
  channel: z.string().meta({ description: 'The notification channel' }),
  enabled: z.boolean().optional().meta({ description: 'Whether the preference is enabled' }),
}).meta({ id: 'UserNotificationPreferenceRequest' });
export type UserNotificationPreferenceRequest = z.infer<typeof UserNotificationPreferenceRequest>;
