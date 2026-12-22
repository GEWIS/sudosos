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
 * This is the module page of the authentication-response.
 *
 * @module authentication
 */

import { z } from 'zod';
import { UserResponse } from './user-response';
import { TermsOfServiceStatusSchema } from './terms-of-service-response';
import { OrganBrandingResponse } from './organ-settings-response';
import { RoleWithPermissionsResponse } from './rbac/role-response';

export const AuthProvidersResponse = z.object({
  ldap: z.boolean().meta({ description: 'Whether LDAP authentication is enabled.' }),
}).meta({ id: 'AuthProvidersResponse' });
export type AuthProvidersResponse = z.infer<typeof AuthProvidersResponse>;

const AuthenticationResponse = z.object({
  user: UserResponse.meta({ description: 'The user that has authenticated.' }),
  organs: z.array(UserResponse).meta({ description: 'The organs that the user is a member of.' }),
  organBranding: z.array(OrganBrandingResponse).meta({ description: 'The theme of each of the user\'s organs that has one. Organs without a theme are left out.' }),
  token: z.string().meta({ description: 'The JWT token that can be used as Bearer token for authentication.' }),
  acceptedToS: TermsOfServiceStatusSchema.meta({ description: 'Whether the related user has accepted the Terms of Service or is not required to.' }),
  rolesWithPermissions: z.array(RoleWithPermissionsResponse).meta({ description: 'All unique RBAC permissions the user has' }),
}).meta({ id: 'AuthenticationResponse' });
type AuthenticationResponse = z.infer<typeof AuthenticationResponse>;

export default AuthenticationResponse;
