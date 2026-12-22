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
import { BaseUserResponse } from './user-response';
import { PaginationResult } from '../../helpers/pagination';
import BaseResponse from './base-response';

export const BaseUserNotificationPreferenceResponse = BaseResponse.extend({
  user: BaseUserResponse.meta({ description: 'The user this preference belongs to' }),
  type: z.string().meta({ description: 'The notification type' }),
  channel: z.string().meta({ description: 'The notification channel' }),
  enabled: z.boolean().meta({ description: 'Whether the preference is enabled' }),
  isMandatory: z.boolean().meta({ description: 'Whether the type is mandatory' }),
}).meta({ id: 'BaseUserNotificationPreferenceResponse' });
export type BaseUserNotificationPreferenceResponse = z.infer<typeof BaseUserNotificationPreferenceResponse>;

export const PaginatedUserNotificationPreferenceResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(BaseUserNotificationPreferenceResponse).meta({ description: 'Returned UserNotificationPreference' }),
}).meta({ id: 'PaginatedUserNotificationPreferenceResponse' });
export type PaginatedUserNotificationPreferenceResponse = z.infer<typeof PaginatedUserNotificationPreferenceResponse>;
