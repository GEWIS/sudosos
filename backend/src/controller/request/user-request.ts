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
 * This is the module page of the user-request.
 *
 * @module users
 */

import { z } from 'zod';
import { UserType } from '../../entity/user/user';
import { SUPPORTED_LANGUAGES } from '../../entity/user-setting';
import { ThemeChoiceSchema } from '../response/user-response';

export default interface BaseUserRequest {
  firstName: string;
  lastName?: string;
  nickname?: string;
  canGoIntoDebt: boolean;
  ofAge: boolean;
  email: string;
}

export const CreateUserRequest = z.object({
  firstName: z.string(),
  lastName: z.string().optional(),
  nickname: z.string().nullable().optional(),
  canGoIntoDebt: z.boolean(),
  ofAge: z.boolean(),
  email: z.string(),
  // The validation specification rejects unknown types with its own message.
  type: z.string() as z.ZodType<UserType>,
}).meta({ id: 'CreateUserRequest' });
export type CreateUserRequest = z.infer<typeof CreateUserRequest>;

export const UpdateUserRequest = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  nickname: z.string().nullable().optional(),
  canGoIntoDebt: z.boolean().optional(),
  ofAge: z.boolean().optional(),
  email: z.string().optional(),
  deleted: z.boolean().optional(),
  active: z.boolean().optional(),
  extensiveDataProcessing: z.boolean().optional(),
  inactiveNotificationSend: z.boolean().optional(),
  expiryDate: z.string().nullable().optional().meta({ description: 'ISO date at which the account expires; pass null to clear' }),
  productSelfService: z.boolean().optional().meta({ description: 'Whether organ members can manage this organ\'s products and containers without BAC/GEWIS PM. Only meaningful for organ users.' }),
}).meta({ id: 'UpdateUserRequest' });
export type UpdateUserRequest = z.infer<typeof UpdateUserRequest>;

export const UpdateInvoiceUserRequest = z.object({
  street: z.string().meta({ description: 'Default street to use for invoices.' }),
  postalCode: z.string().meta({ description: 'Default postal code to use for invoices.' }),
  city: z.string().meta({ description: 'Default city to use for invoices.' }),
  country: z.string().meta({ description: 'Default country to use for invoices.' }),
  automatic: z.boolean().meta({ description: 'Whether invoices should be automatically generated' }),
}).meta({ id: 'UpdateInvoiceUserRequest' });
export type UpdateInvoiceUserRequest = z.infer<typeof UpdateInvoiceUserRequest>;

export const AddRoleRequest = z.object({
  roleId: z.int().meta({ description: 'Role to add to the user.' }),
}).meta({ id: 'AddRoleRequest' });
export type AddRoleRequest = z.infer<typeof AddRoleRequest>;

export const PatchUserSettingsRequest = z.object({
  betaEnabled: z.boolean().optional().meta({ description: 'Whether beta features are enabled' }),
  dashboardTheme: z.object({ organId: z.int(), organName: z.string() }).nullable().optional().meta({ description: 'Dashboard theme configuration with organId and organName, or null' }),
  language: z.enum(SUPPORTED_LANGUAGES).optional().meta({ description: 'ISO language code or undefined' }),
  themeChoice: ThemeChoiceSchema.optional().meta({ description: 'The theme the user picked in the wallet' }),
}).meta({ id: 'PatchUserSettingsRequest' });
export type PatchUserSettingsRequest = z.infer<typeof PatchUserSettingsRequest>;

export const PatchUserTypeRequest = z.object({
  // The controller answers types that a user cannot change to with their own error code.
  userType: z.string().meta({ description: 'New user type' }) as z.ZodType<UserType>,
}).meta({ id: 'PatchUserTypeRequest' });
export type PatchUserTypeRequest = z.infer<typeof PatchUserTypeRequest>;
