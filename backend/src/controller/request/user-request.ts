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
 * @module users
 */

import { UserType } from '../../entity/user/user';
import { SupportedLanguage, ThemeChoice } from '../../entity/user-setting';

export default interface BaseUserRequest {
  firstName: string;
  lastName?: string;
  nickname?: string;
  canGoIntoDebt: boolean;
  ofAge: boolean;
  email: string;
}

/**
 * @typedef {object} CreateUserRequest
 * @property {string} firstName.required
 * @property {string} lastName
 * @property {string} nickname
 * @property {boolean} canGoIntoDebt.required
 * @property {boolean} ofAge.required
 * @property {string} email.required
 * @property {string} type.required
 */
export interface CreateUserRequest extends BaseUserRequest {
  type: UserType;
}

/**
 * @typedef {object} UpdateUserRequest
 * @property {string} firstName
 * @property {string} lastName
 * @property {string} nickname
 * @property {boolean} canGoIntoDebt
 * @property {boolean} ofAge
 * @property {string} email
 * @property {string} currentPassword - The current password, required when changing the email address of your own
 *    local account if it has a password
 * @property {boolean} deleted
 * @property {boolean} active
 * @property {boolean} extensiveDataProcessing
 * @property {string} expiryDate - ISO date at which the account expires; pass null to clear - json:{"nullable":true}
 * @property {boolean} productSelfService - Whether organ members can manage this organ's
 *    products and containers without BAC/GEWIS PM. Only meaningful for organ users.
 */
export interface UpdateUserRequest extends Partial<BaseUserRequest> {
  currentPassword?: string;
  active?: boolean;
  deleted?: boolean;
  extensiveDataProcessing?: boolean
  expiryDate?: string | null;
  productSelfService?: boolean;
}


/**
 * @typedef {object} UpdateInvoiceUserRequest
 * @property {string} street.required - Default street to use for invoices.
 * @property {string} postalCode.required - Default postal code to use for invoices.
 * @property {string} city.required - Default city to use for invoices.
 * @property {string} country.required - Default country to use for invoices.
 * @property {boolean} automatic.required - Whether invoices should be automatically generated
 */
export interface UpdateInvoiceUserRequest {
  street: string;
  postalCode: string;
  city: string;
  country: string;
  automatic: boolean,
}


/**
 * @typedef {object} AddRoleRequest
 * @property {integer} roleId.required - Role to add to the user.
 */
export interface AddRoleRequest {
  roleId: number;
}

/**
 * @typedef {object} PatchUserSettingsRequest
 * @property {boolean} betaEnabled - Whether beta features are enabled
 * @property {object} dashboardTheme - Dashboard theme configuration with organId and organName, or null - json:{"nullable":true}
 * @property {string} language - enum:nl-NL,en-US - ISO language code or undefined
 * @property {ThemeChoice} themeChoice - The theme the user picked in the wallet
 */
export interface PatchUserSettingsRequest {
  betaEnabled?: boolean;
  dashboardTheme?: { organId: number; organName: string } | null;
  language?: SupportedLanguage | undefined;
  themeChoice?: ThemeChoice;
}

/**
 * @typedef {object} PatchUserTypeRequest
 * @property {string} userType.required - New user type
 */
export interface PatchUserTypeRequest {
  userType: UserType;
}