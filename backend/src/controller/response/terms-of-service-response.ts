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
 * This is the module page of the terms-of-service-response.
 *
 * @module terms-of-service
 */

import { z } from 'zod';
import { TermsOfServiceStatus } from '../../entity/user/user';

export const TermsOfServiceResponse = z.object({
  versionNumber: z.string().meta({ description: 'The terms of service version number.' }),
  date: z.string().meta({ description: 'The date this version took effect.' }),
  content: z.string().meta({ description: 'The terms of service content.' }),
}).meta({ id: 'TermsOfServiceResponse' });
export type TermsOfServiceResponse = z.infer<typeof TermsOfServiceResponse>;

export const UserTosAcceptanceResponse = z.object({
  versionNumber: z.string().meta({ description: 'The accepted terms of service version number.' }),
  acceptedAt: z.string().meta({ description: 'The date at which this version was accepted.' }),
}).meta({ id: 'UserTosAcceptanceResponse' });
export type UserTosAcceptanceResponse = z.infer<typeof UserTosAcceptanceResponse>;

export const TermsOfServiceStatusSchema = z.enum(TermsOfServiceStatus).meta({ id: 'TermsOfServiceStatus', description: 'The terms of service status of a user' });

export const UserTosResponse = z.object({
  status: TermsOfServiceStatusSchema.meta({ description: 'The TOS status of the user, computed against the current TOS version.' }),
  currentVersion: z.string().meta({ description: 'The current terms of service version number.' }),
  acceptances: z.array(UserTosAcceptanceResponse).meta({ description: 'All TOS versions the user has accepted.' }),
}).meta({ id: 'UserTosResponse' });
export type UserTosResponse = z.infer<typeof UserTosResponse>;
