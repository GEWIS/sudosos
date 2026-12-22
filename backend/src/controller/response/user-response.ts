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
 * This is the module page of the user-response.
 *
 * @module users
 */

import { z } from 'zod';
import BaseResponse from './base-response';
import { PaginationResult } from '../../helpers/pagination';
import { BasePointOfSaleInfoResponse } from './base-point-of-sale-info-response';
import { SUPPORTED_LANGUAGES, THEME_CHOICE_MODES } from '../../entity/user-setting';
import { UserType } from '../../entity/user/user';
import { TermsOfServiceStatusSchema } from './terms-of-service-response';
import { nullable } from '../../openapi/nullable';

export const UserTypeSchema = z.enum(UserType).meta({ id: 'UserType', description: 'The type of a user' });

export const BaseUserResponse = BaseResponse.extend({
  firstName: z.string().meta({ description: 'The name of the user.' }),
  lastName: z.string().meta({ description: 'The last name of the user' }),
  nickname: z.string().nullable().optional().meta({ description: 'The nickname of the user' }),
}).meta({ id: 'BaseUserResponse' });
export type BaseUserResponse = z.infer<typeof BaseUserResponse>;

export const UserResponse = BaseUserResponse.extend({
  active: z.boolean().meta({ description: 'Whether the user activated' }),
  deleted: z.boolean().meta({ description: 'Whether the user is deleted' }),
  type: z.string().meta({ description: 'The type of user' }),
  email: z.string().optional().meta({ description: 'If local user, the e-mail of the user' }),
  tosRequired: z.boolean().optional().meta({ description: 'Whether this user is required to accept the TOS' }),
  acceptedToS: TermsOfServiceStatusSchema.optional().meta({ description: 'The user\'s TOS status, computed against the current version' }),
  extensiveDataProcessing: z.boolean().optional().meta({ description: 'Whether data about this user can be used (non-anonymously) for more data science!' }),
  ofAge: z.boolean().optional().meta({ description: 'Whether someone is old enough to drink beer' }),
  canGoIntoDebt: z.boolean().meta({ description: 'Whether this user can get a negative balance' }),
  memberId: z.int().optional().meta({ description: 'The external id of the user (e.g., GEWIS member ID)' }),
  pos: BasePointOfSaleInfoResponse.optional().meta({ description: 'The related Point of Sale, in case user is a POS type' }),
  expiryDate: z.string().nullable().optional().meta({ description: 'ISO date at which the account expires (null for accounts without expiry)' }),
  productSelfService: z.boolean().optional().meta({ description: 'Whether organ members can manage this organ\'s products and containers' }),
}).meta({ id: 'UserResponse' });
export type UserResponse = z.infer<typeof UserResponse>;

export const InvoiceUserResponse = z.object({
  user: BaseUserResponse.meta({ description: 'User linked to the defaults.' }),
  street: z.string().meta({ description: 'Default street to use for invoices.' }),
  postalCode: z.string().meta({ description: 'Default postal code to use for invoices.' }),
  city: z.string().meta({ description: 'Default city to use for invoices.' }),
  country: z.string().meta({ description: 'Default country to use for invoices.' }),
  automatic: z.boolean().meta({ description: 'Whether invoices should be automatically generated' }),
}).meta({ id: 'InvoiceUserResponse' });
export type InvoiceUserResponse = z.infer<typeof InvoiceUserResponse>;

export const PaginatedUserResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(UserResponse).meta({ description: 'Returned users' }),
}).meta({ id: 'PaginatedUserResponse' });
export type PaginatedUserResponse = z.infer<typeof PaginatedUserResponse>;

export const ThemeChoiceSchema = z.object({
  mode: z.enum(THEME_CHOICE_MODES).meta({ description: 'auto picks the theme of the user\'s organs, default is the plain SudoSOS theme, organ is the theme of the organ in organId' }),
  organId: z.int().optional().meta({ description: 'The organ whose theme the user picked. Required when mode is organ.' }),
}).meta({ id: 'ThemeChoice' });

export const UserSettingsResponse = z.object({
  betaEnabled: z.boolean().meta({ description: 'Whether beta features are enabled' }),
  dashboardTheme: nullable(z.object({ organId: z.int(), organName: z.string() })).meta({ description: 'Dashboard theme configuration with organId and organName, or null' }),
  language: z.enum(SUPPORTED_LANGUAGES).optional().meta({ description: 'ISO language code (e.g., "nl-NL", "en-US") or undefined' }),
  themeChoice: ThemeChoiceSchema.meta({ description: 'The theme the user picked in the wallet' }),
}).meta({ id: 'UserSettingsResponse' });
export type UserSettingsResponse = z.infer<typeof UserSettingsResponse>;

export const AuthenticatorStatusResponse = z.object({
  pin: z.boolean().meta({ description: 'Whether the user has a PIN configured' }),
  nfc: z.boolean().meta({ description: 'Whether the user has an NFC card linked' }),
  local: z.boolean().meta({ description: 'Whether the user has a local password configured' }),
  key: z.boolean().meta({ description: 'Whether the user has an API key configured' }),
  ldap: z.boolean().meta({ description: 'Whether the user is bound to an LDAP account' }),
}).meta({ id: 'AuthenticatorStatusResponse' });
export type AuthenticatorStatusResponse = z.infer<typeof AuthenticatorStatusResponse>;
