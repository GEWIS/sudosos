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

import { Column, Entity, Index, ManyToOne } from 'typeorm';
import BaseEntity from '../base-entity';
import User from '../user/user';

/**
 * The kinds of object a mutation can be recorded against. Used to look up
 * everything that has happened to one invoice, payout, product, role or user.
 * Role assignments are recorded against the role, with the user in `changes`.
 * Authenticators, personal choices and organ settings are recorded against the
 * user or organ they belong to. A server setting is identified by its key.
 */
export enum AuditEntityType {
  TASK = 'Task',
  INVOICE = 'Invoice',
  INVOICE_USER = 'InvoiceUser',
  SELLER_PAYOUT = 'SellerPayout',
  PAYOUT_REQUEST = 'PayoutRequest',
  WRITE_OFF = 'WriteOff',
  TRANSACTION = 'Transaction',
  TRANSFER = 'Transfer',
  PRODUCT = 'Product',
  PRODUCT_CATEGORY = 'ProductCategory',
  CONTAINER = 'Container',
  VAT_GROUP = 'VatGroup',
  POINT_OF_SALE = 'PointOfSale',
  FINE = 'Fine',
  FINE_HANDOUT_EVENT = 'FineHandoutEvent',
  USER_FINE_GROUP = 'UserFineGroup',
  FINE_REPORT = 'FineReport',
  INACTIVE_ADMINISTRATIVE_COST_REPORT = 'InactiveAdministrativeCostReport',
  PAYMENT_REQUEST = 'PaymentRequest',
  INACTIVE_ADMINISTRATIVE_COST = 'InactiveAdministrativeCost',
  ROLE = 'Role',
  USER = 'User',
  SERVER_SETTING = 'ServerSetting',
  BANNER = 'Banner',
  TERMINAL_PAYMENT = 'TerminalPayment',
  STRIPE_DEPOSIT = 'StripeDeposit',
  SERVICE_MESSAGE = 'ServiceMessage',
}

/**
 * The recorded mutations. The value doubles as the message of the
 * matching log line, so that a row in this table and a line in the logs can be
 * found by the same string.
 */
export enum AuditAction {
  TASK_EXPIRE = 'task.expire',
  TASK_ENQUEUE = 'task.enqueue',
  TASK_CLAIM = 'task.claim',
  TASK_RENEW = 'task.renew',
  TASK_COMPLETE = 'task.complete',
  TASK_FAIL = 'task.fail',
  TASK_RETRY = 'task.retry',
  INVOICE_CREATE = 'invoice.create',
  INVOICE_UPDATE = 'invoice.update',
  INVOICE_DELETE = 'invoice.delete',
  INVOICE_USER_UPDATE = 'invoice_user.update',
  INVOICE_USER_DELETE = 'invoice_user.delete',
  SELLER_PAYOUT_CREATE = 'seller_payout.create',
  SELLER_PAYOUT_UPDATE = 'seller_payout.update',
  SELLER_PAYOUT_DELETE = 'seller_payout.delete',
  PAYOUT_REQUEST_CREATE = 'payout_request.create',
  PAYOUT_REQUEST_UPDATE_STATUS = 'payout_request.update_status',
  WRITE_OFF_CREATE = 'write_off.create',
  TRANSACTION_UPDATE = 'transaction.update',
  TRANSACTION_DELETE = 'transaction.delete',
  TRANSFER_CREATE = 'transfer.create',
  TRANSFER_DELETE = 'transfer.delete',
  PRODUCT_CREATE = 'product.create',
  PRODUCT_UPDATE = 'product.update',
  PRODUCT_DELETE = 'product.delete',
  PRODUCT_CATEGORY_CREATE = 'product_category.create',
  PRODUCT_CATEGORY_UPDATE = 'product_category.update',
  PRODUCT_CATEGORY_DELETE = 'product_category.delete',
  CONTAINER_CREATE = 'container.create',
  CONTAINER_UPDATE = 'container.update',
  CONTAINER_DELETE = 'container.delete',
  VAT_GROUP_CREATE = 'vat_group.create',
  VAT_GROUP_UPDATE = 'vat_group.update',
  POINT_OF_SALE_CREATE = 'point_of_sale.create',
  POINT_OF_SALE_UPDATE = 'point_of_sale.update',
  POINT_OF_SALE_UNPAIR = 'point_of_sale.unpair',
  POINT_OF_SALE_DELETE = 'point_of_sale.delete',
  POINT_OF_SALE_PAIR = 'point_of_sale.pair',
  FINE_HANDOUT = 'fine.handout',
  FINE_DELETE = 'fine.delete',
  FINE_HANDOUT_DELETE = 'fine.delete_handout',
  FINE_WAIVE = 'fine.waive',
  FINE_REPORT_CREATE = 'fine_report.create',
  FINE_REPORT_UPDATE = 'fine_report.update',
  FINE_REPORT_DELETE = 'fine_report.delete',
  INACTIVE_ADMINISTRATIVE_COST_REPORT_CREATE = 'inactive_administrative_cost_report.create',
  INACTIVE_ADMINISTRATIVE_COST_REPORT_UPDATE = 'inactive_administrative_cost_report.update',
  INACTIVE_ADMINISTRATIVE_COST_REPORT_DELETE = 'inactive_administrative_cost_report.delete',
  PAYMENT_REQUEST_CREATE = 'payment_request.create',
  PAYMENT_REQUEST_CANCEL = 'payment_request.cancel',
  PAYMENT_REQUEST_MARK_FULFILLED = 'payment_request.mark_fulfilled',
  INACTIVE_ADMINISTRATIVE_COST_CREATE = 'inactive_administrative_cost.create',
  INACTIVE_ADMINISTRATIVE_COST_DELETE = 'inactive_administrative_cost.delete',
  ROLE_CREATE = 'role.create',
  ROLE_UPDATE = 'role.update',
  ROLE_DELETE = 'role.delete',
  ROLE_ADD_PERMISSIONS = 'role.add_permissions',
  ROLE_DELETE_PERMISSION = 'role.delete_permission',
  ROLE_ASSIGN = 'role.assign',
  ROLE_UNASSIGN = 'role.unassign',
  USER_CREATE = 'user.create',
  USER_UPDATE = 'user.update',
  USER_UPDATE_TYPE = 'user.update_type',
  USER_DELETE = 'user.delete',
  USER_REOPEN = 'user.reopen',
  USER_SET_AUTHENTICATOR = 'user.set_authenticator',
  USER_DELETE_AUTHENTICATOR = 'user.delete_authenticator',
  USER_REQUEST_PASSWORD_RESET = 'user.request_password_reset',
  USER_RESET_PASSWORD = 'user.reset_password',
  USER_ACCEPT_TOS = 'user.accept_tos',
  USER_UPDATE_SETTINGS = 'user.update_settings',
  USER_UPDATE_NOTIFICATION_PREFERENCE = 'user.update_notification_preference',
  USER_COMPUTE_WRAPPED = 'user.compute_wrapped',
  ORGAN_UPDATE_SETTINGS = 'organ.update_settings',
  ORGAN_UPDATE_MEMBERS = 'organ.update_members',
  SERVER_SETTING_UPDATE = 'server_setting.update',
  BANNER_CREATE = 'banner.create',
  BANNER_UPDATE = 'banner.update',
  BANNER_DELETE = 'banner.delete',
  TERMINAL_PAYMENT_CREATE = 'terminal_payment.create',
  TERMINAL_PAYMENT_START = 'terminal_payment.start',
  TERMINAL_PAYMENT_DECLINE = 'terminal_payment.decline',
  TERMINAL_PAYMENT_CANCEL = 'terminal_payment.cancel',
  TERMINAL_PAYMENT_SETTLE = 'terminal_payment.settle',
  STRIPE_DEPOSIT_CREATE = 'stripe_deposit.create',
  STRIPE_DEPOSIT_CANCEL = 'stripe_deposit.cancel',
  STRIPE_DEPOSIT_SETTLE = 'stripe_deposit.settle',
  PAYMENT_REQUEST_START = 'payment_request.start',
  PAYMENT_REQUEST_SETTLE = 'payment_request.settle',
  /** Stripe received a payment for a request that was already closed. It is not credited and needs a refund. */
  PAYMENT_REQUEST_SETTLE_REFUSED = 'payment_request.settle_refused',
  /** Stripe received a payment that SudoSOS could not book. A later delivery of the event may still book it. */
  STRIPE_DEPOSIT_SETTLE_FAILED = 'stripe_deposit.settle_failed',
  TERMINAL_PAYMENT_SETTLE_FAILED = 'terminal_payment.settle_failed',
  PAYMENT_REQUEST_SETTLE_FAILED = 'payment_request.settle_failed',
  SERVICE_MESSAGE_CREATE = 'service_message.create',
  SERVICE_MESSAGE_UPDATE = 'service_message.update',
  SERVICE_MESSAGE_DELETE = 'service_message.delete',
}

/**
 * The parts of the system that change something without a signed-in user.
 */
export enum SystemActor {
  TASK_QUEUE = 'TASK_QUEUE',
  LDAP_SYNC = 'LDAP_SYNC',
  GEWISDB_SYNC = 'GEWISDB_SYNC',
  /** The cron job that warns about and deactivates expired accounts. */
  USER_EXPIRY = 'USER_EXPIRY',
  /** A webhook event from Stripe. */
  STRIPE = 'STRIPE',
  /** Someone who opened the public link of a payment request. */
  PAYMENT_LINK = 'PAYMENT_LINK',
  /** Someone who asked for a password reset. Knowing the email address is enough, so it need not be the account owner. */
  PASSWORD_RESET_REQUEST = 'PASSWORD_RESET_REQUEST',
}

/**
 * A single mutation, recorded so that it stays answerable who changed
 * what. Entries are append-only: nothing updates or deletes them, except that removing a
 * user clears the `actor` of their entries.
 *
 * @typedef {allOf|BaseEntity} AuditLogEntry
 * @property {User} actor - The user that performed the mutation, absent when the
 * system did, or once that user has been removed.
 * @property {string} actorName.required - The name the actor had at the time.
 * @property {string} systemActor - The part of the system that performed the
 * mutation, absent when a user did.
 * @property {string} action.required - The recorded mutation.
 * @property {string} entityType.required - The kind of object that was mutated.
 * @property {string} entityId - The id of the object that was mutated. A string, so
 * that numeric ids and uuids share one column.
 * @property {object} changes - The fields that changed, as JSON.
 */
@Entity()
@Index(['entityType', 'entityId'])
export default class AuditLogEntry extends BaseEntity {
  /**
   * Cleared when the user is removed, so removing a user never removes the record
   * of what they did. The name of the actor is stored separately, which also keeps
   * an entry readable after a rename.
   */
  @Index()
  @ManyToOne(() => User, { nullable: true, eager: true, onDelete: 'SET NULL' })
  public actor: User | null;

  @Column({ length: 255 })
  public actorName: string;

  /**
   * Tells an automated change apart from one by a removed user: neither has an
   * `actor`, and a user can have any name.
   */
  @Column({ type: 'varchar', length: 32, nullable: true })
  public systemActor: SystemActor | null;

  @Column({ length: 64 })
  public action: AuditAction;

  @Column({ length: 64 })
  public entityType: AuditEntityType;

  @Column({ type: 'varchar', length: 64, nullable: true })
  public entityId: string | null;

  @Column({ type: 'simple-json', nullable: true })
  public changes: Record<string, unknown> | null;
}
