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

import BaseResponse from './base-response';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';
import { BasePointOfSaleInfoResponse } from './point-of-sale-response';
import { SupportedLanguage, ThemeChoice } from '../../entity/user-setting';
import { TermsOfServiceStatus } from '../../entity/user/user';
import type { BaseApiKeyResponse } from './api-key-response';

/**
 * enum:MEMBER,ORGAN,LOCAL_USER,LOCAL_ADMIN,INVOICE,POINT_OF_SALE,INTEGRATION - The type of a user
 * @typedef {string} UserType
 */

/**
 * @typedef {allOf|BaseResponse} BaseUserResponse
 * @property {string} firstName.required - The name of the user.
 * @property {string} lastName.required - The last name of the user
 * @property {string} nickname - The nickname of the user
 * @property {BaseApiKeyResponse} apiKey - The API key this account belongs to. Absent for everyone else, so use it to tell a key apart from a person
 */
export interface BaseUserResponse extends BaseResponse {
  firstName: string,
  lastName: string,
  nickname?: string,
  apiKey?: BaseApiKeyResponse,
}

/**
 * @typedef {allOf|BaseUserResponse} UserResponse
 * @property {boolean} active.required - Whether the user activated
 * @property {boolean} deleted.required - Whether the user is deleted
 * @property {string} type.required - The type of user
 * @property {string} email - If local user, the e-mail of the user
 * @property {boolean} tosRequired - Whether this user is required to accept the TOS
 * @property {TermsOfServiceStatus} acceptedToS - The user's TOS status, computed against the current version
 * @property {boolean} extensiveDataProcessing - Whether data about this
 * user can be used (non-anonymously) for more data science!
 * @property {boolean} ofAge - Whether someone is old enough to drink beer
 * @property {boolean} canGoIntoDebt.required - Whether this user can get a negative balance
 * @property {integer} memberId - The external id of the user (e.g., GEWIS member ID)
 * @property {BasePointOfSaleInfoResponse} pos - The related Point of Sale, in case user is a POS type
 * @property {string} expiryDate - ISO date at which the account expires (null for accounts without expiry) - json:{"nullable":true}
 * @property {boolean} productSelfService - Whether organ members can manage this organ's products and containers
 */
export interface UserResponse extends BaseUserResponse {
  active: boolean;
  deleted: boolean;
  type: string;
  email?: string;
  tosRequired?: boolean,
  acceptedToS?: TermsOfServiceStatus;
  extensiveDataProcessing?: boolean;
  ofAge?: boolean;
  canGoIntoDebt: boolean;
  memberId?: number;
  pos?: BasePointOfSaleInfoResponse;
  expiryDate?: string | null;
  productSelfService?: boolean;
}


/**
 * @typedef {object} InvoiceUserResponse
 * @property {BaseUserResponse} user.required - User linked to the defaults.
 * @property {string} street.required - Default street to use for invoices.
 * @property {string} postalCode.required - Default postal code to use for invoices.
 * @property {string} city.required - Default city to use for invoices.
 * @property {string} country.required - Default country to use for invoices.
 * @property {boolean} automatic.required - Whether invoices should be automatically generated
 */
export interface InvoiceUserResponse {
  user: BaseUserResponse,
  street: string;
  postalCode:string;
  city: string;
  country: string;
  automatic: boolean,
}

/**
 * @typedef {object} PaginatedUserResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<UserResponse>} records.required - Returned users
 */
export interface PaginatedUserResponse {
  _pagination: PaginationResult,
  records: UserResponse[],
}

/**
 * @typedef {object} UserSearchProductResponse
 * @property {string} name.required - The name of the product when it was sold
 * @property {integer} amount.required - How many were sold
 */
export interface UserSearchProductResponse {
  name: string;
  amount: number;
}

/**
 * @typedef {object} UserSearchTransactionResponse
 * @property {integer} id.required - The ID of the transaction
 * @property {string} createdAt.required - When the purchase was entered
 * @property {BaseUserResponse} createdBy.required - The user that entered the purchase
 * @property {Array<UserSearchProductResponse>} products.required - What was bought
 * @property {DineroObject} totalPriceInclVat.required - The total price of the purchase
 */
export interface UserSearchTransactionResponse {
  id: number;
  createdAt: string;
  createdBy: BaseUserResponse;
  products: UserSearchProductResponse[];
  totalPriceInclVat: DineroObject;
}

/**
 * A user that a cashier can pick as buyer. Balance, debt and fines are left out on purpose: other
 * people can see the screen of a till.
 * @typedef {allOf|BaseUserResponse} UserSearchResponse
 * @property {integer} memberId - The external id of the user (e.g., GEWIS member ID)
 * @property {boolean} ofAge.required - Whether the user is 18+
 * @property {TermsOfServiceStatus} acceptedToS.required - The user's TOS status. With NOT_ACCEPTED, the user cannot buy anything yet
 * @property {UserSearchTransactionResponse} latestTransaction - The user's latest purchase at the given point of sale, left out when there is none
 */
export interface UserSearchResponse extends BaseUserResponse {
  memberId?: number;
  ofAge: boolean;
  acceptedToS: TermsOfServiceStatus;
  latestTransaction?: UserSearchTransactionResponse;
}

/**
 * @typedef {object} PaginatedUserSearchResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<UserSearchResponse>} records.required - The users found, most likely buyer first
 */
export interface PaginatedUserSearchResponse {
  _pagination: PaginationResult,
  records: UserSearchResponse[],
}

/**
 * @typedef {object} UserSettingsResponse
 * @property {boolean} betaEnabled.required - Whether beta features are enabled
 * @property {object} dashboardTheme.required - Dashboard theme configuration with organId and organName, or null - json:{"nullable":true}
 * @property {string} language - enum:nl-NL,en-US - ISO language code (e.g., "nl-NL", "en-US") or undefined
 * @property {ThemeChoice} themeChoice.required - The theme the user picked in the wallet
 */
export interface UserSettingsResponse {
  betaEnabled: boolean;
  dashboardTheme: { organId: number; organName: string } | null;
  language: SupportedLanguage | undefined;
  themeChoice: ThemeChoice;
}

/**
 * @typedef {object} ThemeChoice
 * @property {string} mode.required - enum:auto,default,organ - auto picks the theme of the user's organs,
 * default is the plain SudoSOS theme, organ is the theme of the organ in organId
 * @property {integer} organId - The organ whose theme the user picked. Required when mode is organ.
 */

/**
 * @typedef {object} AuthenticatorStatusResponse
 * @property {boolean} pin.required - Whether the user has a PIN configured
 * @property {boolean} nfc.required - Whether the user has an NFC card linked
 * @property {boolean} local.required - Whether the user has a local password configured
 * @property {boolean} key.required - Whether the user has an API key configured
 * @property {boolean} ldap.required - Whether the user is bound to an LDAP account
 */
export interface AuthenticatorStatusResponse {
  pin: boolean;
  nfc: boolean;
  local: boolean;
  key: boolean;
  ldap: boolean;
}
