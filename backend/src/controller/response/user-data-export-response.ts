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
 * This is the module page of the user-data-export-response.
 *
 * @module users
 */

import { z } from 'zod';
import {
  AuthenticatorStatusResponse, BaseUserResponse, UserResponse, UserSettingsResponse,
} from './user-response';
import { UserTosResponse } from './terms-of-service-response';
import { nullable } from '../../openapi/nullable';
import { BaseUserNotificationPreferenceResponse } from './user-notification-preference-response';
import { TransactionResponse } from './transaction-response';
import { TransferResponse } from './transfer-response';
import { PayoutRequestResponse } from './payout-request-response';
import { BasePaymentRequestResponse } from './payment-request-response';
import { BasePointOfSaleResponse } from './point-of-sale-response';
import { DineroObject } from './dinero-object';
import { AuditAction, AuditEntityType } from '../../entity/audit/audit-log-entry';
import { PaymentRequestStatus } from '../../entity/payment-request/payment-request-status';
import WrappedResponse from './wrapped-response';
import BalanceResponse from './balance-response';
import { StripeDepositResponse } from './stripe-response';
import { NotificationTypes } from '../../notifications/notification-types';
import { NotificationChannels } from '../../entity/notifications/user-notification-preference';

export const ExportedAuditLogEntryResponse = z.object({
  action: z.enum(AuditAction).meta({ description: 'The recorded mutation' }),
  entityType: z.enum(AuditEntityType).meta({ description: 'The kind of object that was mutated' }),
  entityId: z.string().optional().meta({ description: 'The id of the object that was mutated' }),
  createdAt: z.string().meta({ description: 'When the mutation was recorded (ISO 8601)' }),
}).meta({ id: 'ExportedAuditLogEntryResponse', description: 'Minimal record of an audit log entry performed by the exported user. Omits `changes` and `actor` to avoid exposing other people\'s data.' });
export type ExportedAuditLogEntryResponse = z.infer<typeof ExportedAuditLogEntryResponse>;

export const ExportedPaymentRequestResponse = z.object({
  uuid: z.string().meta({ description: 'UUID v4 identifier of the payment request' }),
  createdAt: z.string().meta({ description: 'When the payment request was created (ISO 8601)' }),
  amount: DineroObject.meta({ description: 'Fixed amount of the request' }),
  status: z.enum(PaymentRequestStatus).meta({ description: 'Derived lifecycle status' }),
  description: nullable(z.string()).meta({ description: 'Description entered by the creator (may mention the recipient)' }),
  for: BaseUserResponse.meta({ description: 'Account credited on payment (redacted if a natural person)' }),
}).meta({ id: 'ExportedPaymentRequestResponse', description: 'Payment request issued by the exported user for another account. The `for` reference is redacted when it is a natural person.' });
export type ExportedPaymentRequestResponse = z.infer<typeof ExportedPaymentRequestResponse>;

export const ExportedMinimalTransactionResponse = z.object({
  id: z.int().meta({ description: 'ID of the transaction or sub-transaction' }),
  createdAt: z.string().meta({ description: 'When the transaction was created (ISO 8601)' }),
  pointOfSale: BasePointOfSaleResponse.meta({ description: 'Point of sale where it took place' }),
  totalPriceInclVat: DineroObject.meta({ description: 'Total amount including VAT' }),
}).meta({ id: 'ExportedMinimalTransactionResponse', description: 'Minimal record of a transaction or sub-transaction involving the user as cashier or seller. Omits buyer identity and product rows to protect other people\'s privacy.' });
export type ExportedMinimalTransactionResponse = z.infer<typeof ExportedMinimalTransactionResponse>;

export const ExportedNotificationLogResponse = z.object({
  type: z.enum(NotificationTypes).meta({ description: 'The kind of notification that was sent' }),
  handler: z.enum(NotificationChannels).optional().meta({ description: 'The channel it was sent through' }),
  createdAt: z.string().meta({ description: 'When the notification was sent (ISO 8601)' }),
}).meta({ id: 'ExportedNotificationLogResponse', description: 'Record of a notification SudoSOS sent to the exported user. Only says which notification was sent and when, since the message itself is not stored.' });
export type ExportedNotificationLogResponse = z.infer<typeof ExportedNotificationLogResponse>;

export const UserDataExportResponse = z.object({
  exportedAt: z.string().meta({ description: 'When this export was generated (ISO 8601)' }),
  user: UserResponse.meta({ description: 'The user\'s profile' }),
  authenticators: AuthenticatorStatusResponse.meta({ description: 'Which authentication methods are configured' }),
  roles: z.array(z.string()).meta({ description: 'Names of the roles the user has' }),
  organs: z.array(BaseUserResponse).meta({ description: 'Organs the user is a member of' }),
  settings: UserSettingsResponse.meta({ description: 'The user\'s settings' }),
  notificationPreferences: z.array(BaseUserNotificationPreferenceResponse).meta({ description: 'Notification preferences' }),
  termsOfService: UserTosResponse.meta({ description: 'Terms of service status and acceptance history' }),
  balance: BalanceResponse.meta({ description: 'The user\'s current balance' }),
  transactions: z.array(TransactionResponse).meta({ description: 'All purchases made by the user, newest first' }),
  createdTransactions: z.array(ExportedMinimalTransactionResponse).meta({ description: 'Transactions the user charged for someone else, newest first (no buyer or products)' }),
  sales: z.array(ExportedMinimalTransactionResponse).meta({ description: 'Sub-transactions credited to the user as container owner from someone else\'s purchase, newest first (no buyer or products)' }),
  transfers: z.array(TransferResponse).meta({ description: 'All transfers from or to the user, newest first. Free text typed by someone else is replaced by `Redacted`: manual transfer descriptions, the reason of a payment request someone else marked as paid, invoice `attention` and `description`, seller payout `reference`, and the reference suffix of seller payout transfer descriptions' }),
  payoutRequests: z.array(PayoutRequestResponse).meta({ description: 'All payout requests made by the user' }),
  deposits: z.array(StripeDepositResponse).meta({ description: 'All online deposits started by the user, including ones that never completed, newest first' }),
  paymentRequests: z.array(BasePaymentRequestResponse).meta({ description: 'All payment requests for the user (including pending, expired, and cancelled), newest first. The description is replaced by `Redacted` when someone else created the request' }),
  auditLog: z.array(ExportedAuditLogEntryResponse).meta({ description: 'Financial mutations performed by the user, newest first (without `changes`)' }),
  createdPaymentRequests: z.array(ExportedPaymentRequestResponse).meta({ description: 'Payment requests created by the user for someone else, newest first' }),
  wrapped: z.array(WrappedResponse).meta({ description: 'The user\'s Wrapped of every year, newest first' }),
  notifications: z.array(ExportedNotificationLogResponse).meta({ description: 'Notifications sent to the user, newest first' }),
}).meta({ id: 'UserDataExportResponse', description: 'All personal data SudoSOS holds about one user, for a GDPR access request. Secrets (passwords, PINs, NFC codes, keys) are never included: only whether each authentication method is configured.' });
export type UserDataExportResponse = z.infer<typeof UserDataExportResponse>;
