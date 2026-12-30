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
 * @module api-keys
 */

import { PERMISSION_VOCABULARY } from './permission-vocabulary';

/**
 * Something an API key may do: a permission with relation `all`.
 */
export interface ApiKeyScope {
  entity: string;
  action: string;
  attributes: string[];
}

/**
 * A scope an API key may have. Its `attributes` are always `attributes`, plus any of
 * `optionalAttributes`.
 */
export interface ApiKeyScopeOption {
  entity: string;
  action: string;
  attributes: readonly string[];
  optionalAttributes: readonly string[];
}

/**
 * The actions an API key may have, by entity. An allowlist, so that a new permission stays out of
 * reach of keys until someone decides otherwise.
 *
 * Never add an action that gives someone access: changing accounts, authenticators, roles, points
 * of sale or API keys. What it changes would outlive the key. Left out for other reasons are card
 * payments at a terminal, top-ups and accepting the terms, which belong to whoever is signed in, and
 * `SimpleFile`, which only exists in development.
 *
 * To record sales, the account of the key must also be a cashier of the point of sale, see
 * `TransactionService.verifyPosAuthorization`.
 */
const ALLOWED_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  AuditLog: ['get'],
  Authenticator: ['get'],
  Balance: ['get'],
  Banner: ['create', 'delete', 'get', 'update'],
  Container: ['create', 'delete', 'get', 'update'],
  Fine: ['create', 'delete', 'get', 'notify', 'update'],
  InactiveAdministrativeCost: ['create', 'delete', 'get', 'notify', 'update'],
  Invoice: ['create', 'delete', 'get', 'update'],
  Maintenance: ['override', 'update'],
  OrganSetting: ['get', 'update'],
  PaymentRequest: ['create', 'get', 'update'],
  PayoutRequest: ['create', 'get', 'update'],
  PointOfSale: ['get'],
  Product: ['create', 'delete', 'get', 'update'],
  ProductCategory: ['create', 'delete', 'get', 'update'],
  Role: ['get'],
  Roles: ['get'],
  SellerPayout: ['create', 'delete', 'get', 'update'],
  ServerSettings: ['update'],
  Task: ['get', 'retry'],
  TerminalPayment: ['cancel', 'get'],
  TermsOfService: ['get'],
  Transaction: ['create', 'delete', 'get', 'update'],
  Transfer: ['create', 'delete', 'get'],
  User: ['get'],
  UserDataExport: ['get'],
  UserNotificationPreference: ['get', 'update'],
  VatGroup: ['create', 'get', 'update'],
  Wrapped: ['get', 'update'],
  WriteOff: ['create', 'get'],
};

/**
 * Every scope an API key may have, in the order of the permission vocabulary.
 */
export const API_KEY_SCOPES: readonly ApiKeyScopeOption[] = PERMISSION_VOCABULARY
  .filter(({ entity, action }) => ALLOWED_ACTIONS[entity]?.includes(action))
  .map(({ entity, action }) => ({
    entity,
    action,
    // The user lists ask for these three names and only hide `email` from callers without it. `*`
    // would also open the personal settings of a user.
    ...(entity === 'User'
      ? { attributes: ['id', 'firstName', 'lastName'], optionalAttributes: ['email'] }
      : { attributes: ['*'], optionalAttributes: [] }),
  }));
