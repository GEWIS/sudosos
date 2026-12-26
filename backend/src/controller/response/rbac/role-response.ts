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
 * @module rbac
 */

import BaseResponse from '../base-response';
import PermissionResponse from './permission-response';

/**
 * @typedef {allOf|BaseResponse} RoleResponse
 * @property {string} name.required - The name of the role.
 * @property {boolean} systemDefault.required - Whether the role is a system default role
 * @property {Array<string>} userTypes - The user types this role is default for
 * @property {string} ldapGroup - The AD group whose membership the LDAP sync applies to this role, or null when the role sync is not configured or does not manage the role - json:{"nullable":true}
 */

/**
 * @typedef {allOf|RoleResponse} RoleWithPermissionsResponse
 * @property {Array<PermissionResponse>} permissions.required - The permissions with regards to the entity.
 */
export default interface RoleResponse extends BaseResponse {
  name: string;
  systemDefault: boolean;
  userTypes?: string[];
  ldapGroup: string | null;
  permissions?: PermissionResponse[];
}
