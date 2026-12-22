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
 * This is the module page of the server-status-response.
 *
 * @module internal/server-status
 */

import { z } from 'zod';

export const ServerStatusResponse = z.object({
  maintenanceMode: z.boolean().meta({ description: 'Whether the server is in maintenance mode' }),
}).meta({ id: 'ServerStatusResponse' });
export type ServerStatusResponse = z.infer<typeof ServerStatusResponse>;

export const ReadinessResponse = z.object({
  ready: z.boolean().meta({ description: 'Whether the server can handle requests' }),
  database: z.enum(['up', 'down']).meta({ description: 'Whether the database answers queries' }),
  redis: z.enum(['up', 'down', 'disabled']).meta({ description: 'Whether Redis answers commands. `disabled` when the server runs without Redis (outside production).' }),
}).meta({ id: 'ReadinessResponse' });
export type ReadinessResponse = z.infer<typeof ReadinessResponse>;
