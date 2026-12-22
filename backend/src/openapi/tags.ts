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
 * The tags that group the operations in the OpenAPI specification.
 *
 * @module internal/openapi
 */

export const API_TAGS = {
  auditLogs: 'Operations of the audit log controller',
  authenticate: 'Operations of the authentication controller',
  balance: 'Operations of the balance controller',
  banners: 'Operations of the banner controller',
  containers: 'Operations of the container controller',
  debtors: 'Operations of the debtor controller',
  files: 'Operations of the simple file controller',
  inactiveAdministrativeCosts: 'Operations of the inactive administrative cost controller',
  invoices: 'Operations of the invoice controller',
  paymentRequests: 'Operations of the payment request controller',
  paymentRequestsPublic: 'Unauthenticated share-link surface',
  payoutRequests: 'Operations of the payout request controller',
  pointsOfSale: 'Operations of the point of sale controller',
  productCategories: 'Operations of the product category controller',
  products: 'Operations of the product controller',
  rbac: 'Operations of the RBAC controller',
  root: 'Operations of the root controller',
  sellerPayouts: 'Operations of the seller payout controller',
  serverSettings: 'Operations of the server settings controller',
  stripe: 'Operations of the Stripe controller',
  sync: 'Operations of the sync controller',
  terminalPayments: 'Operations of the terminal payment controller',
  termsOfService: 'Operations of the terms of service controller',
  test: 'Operations of the test controller',
  transactions: 'Operations of the transaction controller',
  transfers: 'Operations of the transfer controller',
  userNotificationPreferences: 'Operations of the user notification preference controller',
  users: 'Operations of the user controller',
  vatGroups: 'Operations of the VAT group controller',
  writeOffs: 'Operations of the write-off controller',
} as const satisfies Record<string, string>;

export type ApiTag = keyof typeof API_TAGS;
