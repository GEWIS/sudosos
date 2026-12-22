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
 * This is the module page of the rbac-request.
 *
 * @module rbac
 */

import { z } from 'zod';

export const UpdateRoleRequest = z.object({
  name: z.string().meta({ description: 'Name of the role' }),
}).meta({ id: 'UpdateRoleRequest' });
export type UpdateRoleRequest = z.infer<typeof UpdateRoleRequest>;

export const CreatePermissionParams = z.object({
  entity: z.string().meta({ description: 'Entity' }),
  action: z.string().meta({ description: 'Action' }),
  relation: z.string().meta({ description: 'Relation' }),
  attributes: z.array(z.string()).meta({ description: 'Attributes' }),
}).meta({ id: 'CreatePermissionParams' });
export type CreatePermissionParams = z.infer<typeof CreatePermissionParams>;

export const CreatePermissionsRequest = z.array(CreatePermissionParams);
