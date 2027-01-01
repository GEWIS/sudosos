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

import {
  AuthenticatorStatusResponse, BaseUserResponse, UserResponse, UserSettingsResponse,
} from './user-response';
import { UserTosResponse } from './terms-of-service-response';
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
import type { TaskStatus } from '../../entity/task';
import { NotificationTypes } from '../../notifications/notification-types';
import { NotificationChannels } from '../../entity/notifications/user-notification-preference';

/**
 * Minimal record of an audit log entry performed by the exported user.
 * Omits `changes` and `actor` to avoid exposing other people's data.
 *
 * @typedef {object} ExportedAuditLogEntryResponse
 * @property {string} action.required - enum:task.expire,task.enqueue,task.claim,task.renew,task.complete,task.fail,task.retry,invoice.create,invoice.update,invoice.delete,invoice_user.update,invoice_user.delete,seller_payout.create,seller_payout.update,seller_payout.delete,payout_request.create,payout_request.update_status,write_off.create,transaction.update,transaction.delete,transfer.create,transfer.delete,product.create,product.update,product.delete,product_category.create,product_category.update,product_category.delete,container.create,container.update,container.delete,vat_group.create,vat_group.update,point_of_sale.create,point_of_sale.update,point_of_sale.unpair,point_of_sale.delete,point_of_sale.pair,fine.handout,fine.delete,fine.delete_handout,fine.waive,fine_report.create,fine_report.update,fine_report.delete,inactive_administrative_cost_report.create,inactive_administrative_cost_report.update,inactive_administrative_cost_report.delete,payment_request.create,payment_request.cancel,payment_request.mark_fulfilled,inactive_administrative_cost.create,inactive_administrative_cost.delete,role.create,role.update,role.delete,role.add_permissions,role.delete_permission,role.assign,role.unassign,user.create,user.update,user.update_type,user.delete,user.reopen,user.set_authenticator,user.delete_authenticator,user.request_password_reset,user.reset_password,user.accept_tos,user.update_settings,user.update_notification_preference,user.compute_wrapped,organ.update_settings,organ.update_members,server_setting.update,banner.create,banner.update,banner.delete,terminal_payment.create,terminal_payment.start,terminal_payment.decline,terminal_payment.cancel,terminal_payment.settle,stripe_deposit.create,stripe_deposit.cancel,stripe_deposit.settle,payment_request.start,payment_request.settle,payment_request.settle_refused,stripe_deposit.settle_failed,terminal_payment.settle_failed,payment_request.settle_failed,api_key.create,api_key.update,api_key.roll,api_key.delete - The recorded mutation
 * @property {string} entityType.required - enum:Task,Invoice,InvoiceUser,SellerPayout,PayoutRequest,WriteOff,Transaction,Transfer,Product,ProductCategory,Container,VatGroup,PointOfSale,Fine,FineReport,FineHandoutEvent,UserFineGroup,PaymentRequest,InactiveAdministrativeCost,InactiveAdministrativeCostReport,Role,User,ServerSetting,Banner,TerminalPayment,StripeDeposit,ApiKey - The kind of object that was mutated
 * @property {string} entityId - The id of the object that was mutated
 * @property {string} createdAt.required - When the mutation was recorded (ISO 8601)
 */
export interface ExportedAuditLogEntryResponse {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId?: string;
  createdAt: string;
}

/**
 * @typedef {object} ExportedApiKeyResponse
 * @property {integer} id.required - The id of the API key
 * @property {string} name.required - The name of the API key
 * @property {string} createdAt.required - When the user created the API key (ISO 8601)
 */
export interface ExportedApiKeyResponse {
  id: number;
  name: string;
  createdAt: string;
}

/**
 * Payment request issued by the exported user for another account.
 * The `for` reference is redacted when it is a natural person.
 *
 * @typedef {object} ExportedPaymentRequestResponse
 * @property {string} uuid.required - UUID v4 identifier of the payment request
 * @property {string} createdAt.required - When the payment request was created (ISO 8601)
 * @property {DineroObject} amount.required - Fixed amount of the request
 * @property {string} status.required - enum:PENDING,PAID,EXPIRED,CANCELLED - Derived lifecycle status
 * @property {string} description - Description entered by the creator (may mention the recipient) - json:{"nullable":true}
 * @property {BaseUserResponse} for.required - Account credited on payment (redacted if a natural person)
 */
export interface ExportedPaymentRequestResponse {
  uuid: string;
  createdAt: string;
  amount: DineroObject;
  status: PaymentRequestStatus;
  description: string | null;
  for: BaseUserResponse;
}

/**
 * Minimal record of a transaction or sub-transaction involving the user as cashier
 * or seller. Omits buyer identity and product rows to protect other people's privacy.
 *
 * @typedef {object} ExportedMinimalTransactionResponse
 * @property {integer} id.required - ID of the transaction or sub-transaction
 * @property {string} createdAt.required - When the transaction was created (ISO 8601)
 * @property {BasePointOfSaleResponse} pointOfSale.required - Point of sale where it took place
 * @property {DineroObject} totalPriceInclVat.required - Total amount including VAT
 */
export interface ExportedMinimalTransactionResponse {
  id: number;
  createdAt: string;
  pointOfSale: BasePointOfSaleResponse;
  totalPriceInclVat: DineroObject;
}

/**
 * Record of a notification SudoSOS sent to the exported user. Only says which
 * notification was sent and when, since the message itself is not stored.
 *
 * @typedef {object} ExportedNotificationLogResponse
 * @property {string} type.required - The kind of notification that was sent
 * @property {string} handler - enum:EMAIL - The channel it was sent through
 * @property {string} createdAt.required - When the notification was sent (ISO 8601)
 */
export interface ExportedNotificationLogResponse {
  type: NotificationTypes;
  handler?: NotificationChannels;
  createdAt: string;
}

/**
 * @typedef {object} ExportedUnsentNotificationResponse
 * @property {string} type.required - The kind of notification
 * @property {string} handler.required - enum:EMAIL - The channel it should be sent through
 * @property {string} status.required - enum:pending,processing,failed - Whether it is waiting, being sent or was given up on
 * @property {string} createdAt.required - When the notification was queued (ISO 8601)
 */
export interface ExportedUnsentNotificationResponse {
  type: NotificationTypes;
  handler: NotificationChannels;
  status: TaskStatus;
  createdAt: string;
}

/**
 * @typedef {object} ExportedQuickBuySpotResponse
 * @property {integer} pointOfSaleId.required - The point of sale of the dock
 * @property {integer} productId.required - The product
 * @property {integer} spot.required - The last spot of the product, from 0 on the left
 * @property {boolean} onDock.required - Whether the product was on the dock at the last purchase
 */
export interface ExportedQuickBuySpotResponse {
  pointOfSaleId: number;
  productId: number;
  spot: number;
  onDock: boolean;
}

/**
 * All personal data SudoSOS holds about one user, for a GDPR access request.
 * Secrets (passwords, PINs, NFC codes, keys) are never included: only whether
 * each authentication method is configured.
 *
 * @typedef {object} UserDataExportResponse
 * @property {string} exportedAt.required - When this export was generated (ISO 8601)
 * @property {UserResponse} user.required - The user's profile
 * @property {AuthenticatorStatusResponse} authenticators.required - Which authentication methods are configured
 * @property {Array<string>} roles.required - Names of the roles the user has
 * @property {Array<BaseUserResponse>} organs.required - Organs the user is a member of
 * @property {UserSettingsResponse} settings.required - The user's settings
 * @property {Array<BaseUserNotificationPreferenceResponse>} notificationPreferences.required - Notification preferences
 * @property {UserTosResponse} termsOfService.required - Terms of service status and acceptance history
 * @property {BalanceResponse} balance.required - The user's current balance
 * @property {Array<TransactionResponse>} transactions.required - All purchases made by the user, newest first
 * @property {Array<ExportedMinimalTransactionResponse>} createdTransactions.required - Transactions the user charged for someone else, newest first (no buyer or products)
 * @property {Array<ExportedMinimalTransactionResponse>} sales.required - Sub-transactions credited to the user as container owner from someone else's purchase, newest first (no buyer or products)
 * @property {Array<TransferResponse>} transfers.required - All transfers from or to the user, newest first. Free text typed by someone else is replaced by `Redacted`: manual transfer descriptions, the reason of a payment request someone else marked as paid, invoice `attention` and `description`, seller payout `reference`, and the reference suffix of seller payout transfer descriptions
 * @property {Array<PayoutRequestResponse>} payoutRequests.required - All payout requests made by the user
 * @property {Array<StripeDepositResponse>} deposits.required - All online deposits started by the user, including ones that never completed, newest first
 * @property {Array<BasePaymentRequestResponse>} paymentRequests.required - All payment requests for the user (including pending, expired, and cancelled), newest first. The description is replaced by `Redacted` when someone else created the request
 * @property {Array<ExportedAuditLogEntryResponse>} auditLog.required - Financial mutations performed by the user, newest first (without `changes`)
 * @property {Array<ExportedPaymentRequestResponse>} createdPaymentRequests.required - Payment requests created by the user for someone else, newest first
 * @property {Array<WrappedResponse>} wrapped.required - The user's Wrapped of every year, newest first
 * @property {Array<ExportedQuickBuySpotResponse>} quickBuySpots.required - Where the user's usual products are on their quick-buy docks
 * @property {Array<ExportedNotificationLogResponse>} notifications.required - Notifications sent to the user, newest first
 * @property {Array<ExportedUnsentNotificationResponse>} unsentNotifications.required - Notifications to the user that are waiting or could not be sent, newest first
 * @property {Array<ExportedApiKeyResponse>} apiKeys.required - API keys created by the user that are not revoked, newest first
 */
export interface UserDataExportResponse {
  exportedAt: string;
  user: UserResponse;
  authenticators: AuthenticatorStatusResponse;
  roles: string[];
  organs: BaseUserResponse[];
  settings: UserSettingsResponse;
  notificationPreferences: BaseUserNotificationPreferenceResponse[];
  termsOfService: UserTosResponse;
  balance: BalanceResponse;
  transactions: TransactionResponse[];
  createdTransactions: ExportedMinimalTransactionResponse[];
  sales: ExportedMinimalTransactionResponse[];
  transfers: TransferResponse[];
  payoutRequests: PayoutRequestResponse[];
  deposits: StripeDepositResponse[];
  paymentRequests: BasePaymentRequestResponse[];
  auditLog: ExportedAuditLogEntryResponse[];
  createdPaymentRequests: ExportedPaymentRequestResponse[];
  wrapped: WrappedResponse[];
  quickBuySpots: ExportedQuickBuySpotResponse[];
  notifications: ExportedNotificationLogResponse[];
  unsentNotifications: ExportedUnsentNotificationResponse[];
  apiKeys: ExportedApiKeyResponse[];
}
