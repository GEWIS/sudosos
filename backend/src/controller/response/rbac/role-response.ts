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
 * This is the module page of the role-response.
 *
 * @module rbac
 */

import { z } from 'zod';
import BaseResponse from '../base-response';
import PermissionResponse from './permission-response';
import { nullable } from '../../../openapi/nullable';

const RoleResponse = BaseResponse.extend({
  name: z.string().meta({ description: 'The name of the role.' }),
  systemDefault: z.boolean().meta({ description: 'Whether the role is a system default role' }),
  userTypes: z.array(z.string()).optional().meta({ description: 'The user types this role is default for' }),
  ldapGroup: nullable(z.string()).meta({ description: 'The AD group whose membership the LDAP sync applies to this role, if any' }),
}).meta({ id: 'RoleResponse' });
type RoleResponse = z.infer<typeof RoleResponse>;

export default RoleResponse;

export const RoleWithPermissionsResponse = RoleResponse.extend({
  permissions: z.array(PermissionResponse).meta({ description: 'The permissions with regards to the entity.' }),
}).meta({ id: 'RoleWithPermissionsResponse' });
export type RoleWithPermissionsResponse = z.infer<typeof RoleWithPermissionsResponse>;
