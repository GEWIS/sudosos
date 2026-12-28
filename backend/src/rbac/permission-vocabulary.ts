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

import type PermissionRule from './permission-rule';

/**
 * A resource and action pair that some access check asks `RoleManager.can` about.
 *
 * - `relations` lists every relation a check can pass for this pair. `all` is always listed,
 *   because `RoleManager.can` adds it to every check.
 * - `attributes` lists the named attributes a check asks for, besides the wildcard `*`.
 *   It is empty when every check for this pair asks only for `['*']`. A permission that
 *   grants a field list instead of `*` can only ever satisfy a check that asks for those fields.
 */
export interface PermissionVocabularyEntry {
  entity: string;
  action: string;
  relations: readonly string[];
  attributes: readonly string[];
}

/**
 * Every `(entity, action)` pair the code checks with `RoleManager.can`, sorted by entity
 * and then by action. A permission outside this list can never grant access.
 *
 * Keep it in sync with the policies: `test/unit/rbac/permission-vocabulary.ts` scans every
 * `.can(` call under `src/` and fails on a checked pair that is missing here, and on an
 * entry that no call checks. It also checks relations and attributes that a call passes as
 * literals. What dynamic helpers return is not checked: the relations of helpers such as
 * `UserController.getRelation`, and the `User` `update` attributes, which are the fields of
 * `UpdateUserRequest` (`UserController.getAttributes`). Update those here by hand when such
 * a helper or request changes.
 */
export const PERMISSION_VOCABULARY: readonly PermissionVocabularyEntry[] = [
  { entity: 'ApiKey', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'ApiKey', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'ApiKey', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'ApiKey', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'AuditLog', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'Authenticator', action: 'delete', relations: ['own', 'organ', 'all'], attributes: ['nfcCode'] },
  { entity: 'Authenticator', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  {
    entity: 'Authenticator',
    action: 'update',
    relations: ['own', 'organ', 'all'],
    attributes: ['key', 'nfcCode', 'password', 'pin'],
  },
  { entity: 'Balance', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Banner', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Banner', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'Banner', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'Banner', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'Container', action: 'create', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Container', action: 'delete', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Container', action: 'get', relations: ['own', 'organ', 'public', 'all'], attributes: [] },
  { entity: 'Container', action: 'update', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Fine', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Fine', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'Fine', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'Fine', action: 'notify', relations: ['all'], attributes: [] },
  { entity: 'Fine', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'InactiveAdministrativeCost', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'InactiveAdministrativeCost', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'InactiveAdministrativeCost', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'InactiveAdministrativeCost', action: 'notify', relations: ['all'], attributes: [] },
  { entity: 'InactiveAdministrativeCost', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'Invoice', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Invoice', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'Invoice', action: 'get', relations: ['own', 'all'], attributes: [] },
  { entity: 'Invoice', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'Maintenance', action: 'override', relations: ['all'], attributes: [] },
  { entity: 'Maintenance', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'OrganSetting', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'OrganSetting', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'PaymentRequest', action: 'create', relations: ['own', 'all'], attributes: [] },
  { entity: 'PaymentRequest', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'PaymentRequest', action: 'update', relations: ['own', 'all'], attributes: [] },
  { entity: 'PayoutRequest', action: 'create', relations: ['own', 'all'], attributes: [] },
  { entity: 'PayoutRequest', action: 'get', relations: ['own', 'all'], attributes: [] },
  { entity: 'PayoutRequest', action: 'update', relations: ['own', 'all'], attributes: [] },
  { entity: 'Permission', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Permission', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'PointOfSale', action: 'create', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'PointOfSale', action: 'delete', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'PointOfSale', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'PointOfSale', action: 'update', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Product', action: 'create', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Product', action: 'delete', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Product', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Product', action: 'update', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'ProductCategory', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'ProductCategory', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'ProductCategory', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'ProductCategory', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'Role', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Role', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'Role', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'Role', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'Roles', action: 'create', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Roles', action: 'delete', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Roles', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'SellerPayout', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'SellerPayout', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'SellerPayout', action: 'get', relations: ['organ', 'all'], attributes: [] },
  { entity: 'SellerPayout', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'ServerSettings', action: 'update', relations: ['all'], attributes: ['openingCategories', 'serviceMessage', 'wrappedEnabled'] },
  { entity: 'SimpleFile', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'SimpleFile', action: 'delete', relations: ['all'], attributes: [] },
  { entity: 'SimpleFile', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'StripeDeposit', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Task', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'Task', action: 'retry', relations: ['all'], attributes: [] },
  { entity: 'TerminalPayment', action: 'cancel', relations: ['own', 'all'], attributes: [] },
  { entity: 'TerminalPayment', action: 'create', relations: ['own', 'all'], attributes: [] },
  { entity: 'TerminalPayment', action: 'get', relations: ['own', 'all'], attributes: [] },
  { entity: 'TermsOfService', action: 'get', relations: ['own', 'all'], attributes: [] },
  { entity: 'Transaction', action: 'create', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Transaction', action: 'delete', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Transaction', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Transaction', action: 'update', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Transfer', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Transfer', action: 'delete', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Transfer', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'User', action: 'acceptToS', relations: ['own', 'all'], attributes: [] },
  { entity: 'User', action: 'authenticate', relations: ['own', 'organ', 'all'], attributes: ['pointOfSale'] },
  { entity: 'User', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'User', action: 'delete', relations: ['own', 'organ', 'all'], attributes: [] },
  {
    entity: 'User',
    action: 'get',
    relations: ['own', 'organ', 'all'],
    attributes: ['email', 'firstName', 'id', 'lastName', 'settings'],
  },
  {
    entity: 'User',
    action: 'update',
    relations: ['own', 'organ', 'all'],
    attributes: [
      'active',
      'canGoIntoDebt',
      'deleted',
      'email',
      'expiryDate',
      'extensiveDataProcessing',
      'firstName',
      'lastName',
      'nickname',
      'ofAge',
      'productSelfService',
      'settings',
      'type',
    ],
  },
  { entity: 'UserDataExport', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'UserNotificationPreference', action: 'get', relations: ['own', 'all'], attributes: [] },
  { entity: 'UserNotificationPreference', action: 'update', relations: ['own', 'all'], attributes: [] },
  { entity: 'VatGroup', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'VatGroup', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'VatGroup', action: 'update', relations: ['all'], attributes: [] },
  { entity: 'Wrapped', action: 'get', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'Wrapped', action: 'update', relations: ['own', 'organ', 'all'], attributes: [] },
  { entity: 'WriteOff', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'WriteOff', action: 'get', relations: ['all'], attributes: [] },
];

export function findVocabularyEntry(entity: string, action: string): PermissionVocabularyEntry | undefined {
  return PERMISSION_VOCABULARY.find((e) => e.entity === entity && e.action === action);
}

/**
 * Checks a requested permission against the permission vocabulary: the
 * (entity, action) pair must be listed, the relation must be one of the
 * relations listed for that pair, and every attribute other than '*' must be
 * one of the named attributes listed for that pair.
 * @param permission - The permission to check.
 * @returns A message naming the offending permission, or undefined when the permission is known.
 */
export function findUnknownPermissionReason(permission: PermissionRule): string | undefined {
  const { entity, action, relation, attributes } = permission;
  const name = `${entity}/${action}/${relation}`;

  const entry = findVocabularyEntry(entity, action);
  if (!entry) {
    return `Unknown permission ${name}: action "${action}" on entity "${entity}" is not in the permission vocabulary.`;
  }
  if (!entry.relations.includes(relation)) {
    return `Unknown permission ${name}: relation "${relation}" is not allowed for action "${action}" on entity "${entity}". Allowed relations: ${entry.relations.join(', ')}.`;
  }
  const unknownAttribute = attributes.find((attribute) => attribute !== '*' && !entry.attributes.includes(attribute));
  if (unknownAttribute !== undefined) {
    return `Unknown permission ${name}: attribute "${unknownAttribute}" is not allowed for action "${action}" on entity "${entity}". Allowed attributes: ${['*', ...entry.attributes].join(', ')}.`;
  }
  return undefined;
}
