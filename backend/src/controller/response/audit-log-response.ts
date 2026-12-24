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
 * @module audit-logs
 */

import BaseResponse from './base-response';
import { AuditAction, AuditEntityType, SystemActor } from '../../entity/audit/audit-log-entry';
import { BaseUserResponse } from './user-response';
import { BasePointOfSaleResponse } from './point-of-sale-response';
import { PaginationResult } from '../../helpers/pagination';

/**
 * @typedef {allOf|BaseUserResponse} AuditActorResponse
 * @property {string} type.required - enum:MEMBER,ORGAN,LOCAL_USER,LOCAL_ADMIN,INVOICE,POINT_OF_SALE,INTEGRATION - The type of the user
 * @property {BasePointOfSaleResponse} pos - The point of sale as it is now, also when it is deleted. Only present
 * when a till performed the mutation, because all tills have the same user name
 */
export interface AuditActorResponse extends BaseUserResponse {
  type: string,
  pos?: BasePointOfSaleResponse,
}

/**
 * @typedef {allOf|BaseResponse} AuditLogEntryResponse
 * @property {AuditActorResponse} actor - The user that performed the mutation, absent
 * when the system did, or once that user has been removed
 * @property {string} actorName.required - The name the actor had at the time
 * @property {string} systemActor - enum:LDAP_SYNC,GEWISDB_SYNC,USER_EXPIRY,STRIPE,PAYMENT_LINK,PASSWORD_RESET_REQUEST - The part of the system that performed the mutation, absent when a user did
 * @property {string} action.required - enum:invoice.create,invoice.update,invoice.delete,invoice_user.update,invoice_user.delete,seller_payout.create,seller_payout.update,seller_payout.delete,payout_request.create,payout_request.update_status,write_off.create,transaction.update,transaction.delete,transfer.create,transfer.delete,product.create,product.update,product.delete,product_category.create,product_category.update,product_category.delete,container.create,container.update,container.delete,vat_group.create,vat_group.update,point_of_sale.create,point_of_sale.update,point_of_sale.unpair,point_of_sale.delete,point_of_sale.pair,fine.handout,fine.delete,fine.delete_handout,fine.waive,fine_report.create,fine_report.update,fine_report.delete,inactive_administrative_cost_report.create,inactive_administrative_cost_report.update,inactive_administrative_cost_report.delete,payment_request.create,payment_request.cancel,payment_request.mark_fulfilled,inactive_administrative_cost.create,inactive_administrative_cost.delete,role.create,role.update,role.delete,role.add_permissions,role.delete_permission,role.assign,role.unassign,user.create,user.update,user.update_type,user.delete,user.set_authenticator,user.delete_authenticator,user.request_password_reset,user.reset_password,user.accept_tos,user.update_settings,user.update_notification_preference,user.compute_wrapped,organ.update_settings,organ.update_members,server_setting.update,banner.create,banner.update,banner.delete,terminal_payment.create,terminal_payment.start,terminal_payment.decline,terminal_payment.cancel,terminal_payment.settle,stripe_deposit.create,stripe_deposit.cancel,stripe_deposit.settle,payment_request.start,payment_request.settle,payment_request.settle_refused,stripe_deposit.settle_failed,terminal_payment.settle_failed,payment_request.settle_failed - The recorded mutation
 * @property {string} entityType.required - enum:Invoice,InvoiceUser,SellerPayout,PayoutRequest,WriteOff,Transaction,Transfer,Product,ProductCategory,Container,VatGroup,PointOfSale,Fine,FineReport,FineHandoutEvent,UserFineGroup,PaymentRequest,InactiveAdministrativeCost,InactiveAdministrativeCostReport,Role,User,ServerSetting,Banner,TerminalPayment,StripeDeposit - The kind of object that was mutated
 * @property {string} entityId - The id of the object that was mutated
 * @property {object} changes - The fields that changed, keyed by field name
 */
export interface AuditLogEntryResponse extends BaseResponse {
  actor?: AuditActorResponse,
  actorName: string,
  systemActor?: SystemActor,
  action: AuditAction,
  entityType: AuditEntityType,
  entityId?: string,
  changes?: Record<string, unknown>,
}

/**
 * @typedef {object} PaginatedAuditLogEntryResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<AuditLogEntryResponse>} records.required - Returned audit log entries
 */
export interface PaginatedAuditLogEntryResponse {
  _pagination: PaginationResult,
  records: AuditLogEntryResponse[],
}
