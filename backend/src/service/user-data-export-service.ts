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

import dinero from 'dinero.js';
import { Not } from 'typeorm';
import WithManager from '../database/with-manager';
import User, { UserType } from '../entity/user/user';
import Role from '../entity/rbac/role';
import OrganMembership from '../entity/organ/organ-membership';
import Transaction from '../entity/transactions/transaction';
import SubTransaction from '../entity/transactions/sub-transaction';
import TerminalPayment from '../entity/transactions/terminal/terminal-payment';
import AuditLogEntry from '../entity/audit/audit-log-entry';
import PaymentRequest from '../entity/payment-request/payment-request';
import Wrapped from '../entity/wrapped';
import QuickBuySpot from '../entity/point-of-sale/quick-buy-spot';
import StripeDeposit from '../entity/stripe/stripe-deposit';
import NotificationLog from '../entity/notifications/notification-log';
import Task, { TaskStatus } from '../entity/task';
import ApiKey from '../entity/api-key';
import {
  ExportedApiKeyResponse,
  ExportedAuditLogEntryResponse,
  ExportedMinimalTransactionResponse,
  ExportedNotificationLogResponse,
  ExportedUnsentNotificationResponse,
  ExportedPaymentRequestResponse,
  UserDataExportResponse,
} from '../controller/response/user-data-export-response';
import { BaseUserResponse } from '../controller/response/user-response';
import { TransactionResponse } from '../controller/response/transaction-response';
import { DineroObject } from '../controller/response/dinero-object';
import UserService from './user-service';
import PointOfSaleService from './point-of-sale-service';
import TermsOfServiceService from './terms-of-service-service';
import TransactionService, { sumSubTransactionRows } from './transaction-service';
import TransferService from './transfer-service';
import PayoutRequestService from './payout-request-service';
import PaymentRequestService from './payment-request-service';
import UserNotificationPreferenceService from './user-notification-preference-service';
import WrappedService from './wrapped-service';
import BalanceService from './balance-service';
import StripeService from './stripe-service';
import UserSettingsStore from '../user-settings/user-settings-store';

/**
 * Placeholder replacing any user reference that must not be exposed in a GDPR export.
 * Satisfies `BaseUserResponse` (`id`, `firstName`, and `lastName` are required; timestamps
 * are optional) so reused response typedefs stay valid.
 */
export const REDACTED_USER: Readonly<BaseUserResponse> = Object.freeze({
  id: 0,
  firstName: 'Redacted',
  lastName: '',
});

/**
 * User types that represent shared or system accounts rather than natural persons.
 * Checked as an allowlist so unknown or future `UserType` values fail closed (redacted).
 */
export const NON_PERSON_USER_TYPES: ReadonlySet<UserType> = new Set([
  UserType.ORGAN,
  UserType.POINT_OF_SALE,
  UserType.INTEGRATION,
  UserType.API_KEY,
]);

/**
 * Replaces free text that someone other than the subject typed, since it can mention other people.
 */
export const REDACTED_TEXT = 'Redacted';

const EXTERNAL_FULFILMENT_DESCRIPTION = /^(PaymentRequest [0-9a-f-]+ fulfilled externally by )(\d+)(: )(.*)$/is;
const SELLER_PAYOUT_DESCRIPTION = /^(Seller payout: )(.*)$/is;

/**
 * Fields that link a transfer to the record it was created for, or to the transfer it reverses
 * (whose description SudoSOS writes itself). A transfer with none of them
 * is a manual transfer, and its description was typed by an admin. A link that is missing from
 * this list or was not loaded makes a transfer look manual, so its description is redacted:
 * this fails closed.
 */
const TRANSFER_LINK_KEYS = [
  'invoice', 'creditInvoice', 'deposit', 'payoutRequest', 'sellerPayout', 'fine', 'waivedFines',
  'writeOff', 'inactiveAdministrativeCost', 'terminalPayment', 'paymentRequest', 'reversesId',
] as const;

/** A reference to a user, at `key` of a response or an array. */
interface UserRefSite {
  container: Record<string, unknown>;
  key: string;
  id: number;
}

function isUserReference(value: unknown): value is { id: number; firstName: unknown; lastName: unknown } {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || value instanceof Date) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'number'
    && Object.prototype.hasOwnProperty.call(record, 'firstName')
    && Object.prototype.hasOwnProperty.call(record, 'lastName')
  );
}

const hasOwn = (record: Record<string, unknown>, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key);

/** A `TransferResponse`: the only response with both `amountInclVat` and a `description`. */
function isTransferResponse(record: Record<string, unknown>): boolean {
  return hasOwn(record, 'amountInclVat') && typeof record.description === 'string';
}

/** A `BasePaymentRequestResponse`, which unlike the export's own minimal shape has `createdBy`. */
function isPaymentRequestResponse(record: Record<string, unknown>): boolean {
  return hasOwn(record, 'uuid') && hasOwn(record, 'createdBy') && typeof record.description === 'string';
}

/** A `BaseInvoiceResponse`, the only response with `addressee`. */
function isInvoiceResponse(record: Record<string, unknown>): boolean {
  return hasOwn(record, 'addressee') && hasOwn(record, 'totalInclVat');
}

/** A `SellerPayoutResponse`. `BannerResponse` also has `startDate` and `endDate`, but not `requestedBy` or `reference`. */
function isSellerPayoutResponse(record: Record<string, unknown>): boolean {
  return hasOwn(record, 'startDate') && hasOwn(record, 'endDate') && hasOwn(record, 'requestedBy') && typeof record.reference === 'string';
}

/**
 * Redacts the free text of a response that someone other than the subject may have typed,
 * except for {@link EXTERNAL_FULFILMENT_DESCRIPTION}, which also refers to a user.
 */
function redactFreeText(record: Record<string, unknown>, subjectId: number): void {
  if (isTransferResponse(record)) {
    const description = record.description as string;
    if (TRANSFER_LINK_KEYS.every((link) => record[link] == null)) {
      record.description = REDACTED_TEXT;
    } else if (record.sellerPayout != null && description.length > 0) {
      const [, prefix, reference] = SELLER_PAYOUT_DESCRIPTION.exec(description) ?? [undefined, '', description];
      if (reference.length > 0) record.description = `${prefix}${REDACTED_TEXT}`;
    }
  }
  if (isPaymentRequestResponse(record)) {
    const { createdBy } = record;
    if (!isUserReference(createdBy) || createdBy.id !== subjectId) record.description = REDACTED_TEXT;
  }
  if (isInvoiceResponse(record)) {
    for (const key of ['attention', 'description']) {
      const text = record[key];
      if (typeof text === 'string' && text.length > 0) record[key] = REDACTED_TEXT;
    }
  }
  if (isSellerPayoutResponse(record) && (record.reference as string).length > 0) {
    record.reference = REDACTED_TEXT;
  }
}

/**
 * Walks a response tree in place and redacts references to any user other than
 * `subjectId` or a type in {@link NON_PERSON_USER_TYPES}.
 *
 * Also redacts free text that someone other than the subject typed, since it can name other
 * people and can't be scanned reliably:
 * - the description of a manual transfer (a transfer not linked to any record),
 * - the description of a payment request the subject did not create,
 * - the reason in `PaymentRequestService.markFulfilledExternally` descriptions, unless the
 *   subject fulfilled it. Its `by <actorId>` part follows the user rule above,
 * - the `attention` and `description` fields of an invoice (`addressee` and `reference` are kept),
 * - the `reference` of a seller payout, and the reference suffix (or full non-standard
 *   description) of its linked transfer.
 *
 * Unknown user IDs and unrecognised `UserType` values fail closed (are redacted).
 */
export async function redactOtherUsers<T>(
  root: T,
  subjectId: number,
  lookupUserTypes: (ids: number[]) => Promise<Map<number, UserType>>,
): Promise<T> {
  const userSites: UserRefSite[] = [];
  const fulfilmentSites: UserRefSite[] = [];
  const visited = new WeakSet<object>();

  const collect = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || value instanceof Date) return;
    if (visited.has(value)) return;
    visited.add(value);

    const container = value as Record<string, unknown>;
    // Before looking for fulfilment descriptions, so one that is redacted in full is left alone.
    redactFreeText(container, subjectId);
    for (const key of Object.keys(container)) {
      const entry = container[key];
      if (isUserReference(entry)) {
        userSites.push({ container, key, id: entry.id });
      } else if (key === 'description' && typeof entry === 'string') {
        const match = EXTERNAL_FULFILMENT_DESCRIPTION.exec(entry);
        if (match) fulfilmentSites.push({ container, key, id: Number(match[2]) });
      }
      collect(entry);
    }
  };

  collect(root);

  const idsToLookup = new Set([...userSites, ...fulfilmentSites].map(({ id }) => id));
  idsToLookup.delete(subjectId);
  const types = idsToLookup.size > 0
    ? await lookupUserTypes([...idsToLookup])
    : new Map<number, UserType>();

  const shouldRedact = (id: number): boolean => {
    if (id === subjectId) return false;
    const type = types.get(id);
    return type === undefined || !NON_PERSON_USER_TYPES.has(type);
  };

  userSites.forEach(({ container, key, id }) => {
    if (shouldRedact(id)) container[key] = REDACTED_USER;
  });

  fulfilmentSites.forEach(({ container, key, id }) => {
    container[key] = (container[key] as string).replace(
      EXTERNAL_FULFILMENT_DESCRIPTION,
      (_match, prefix: string, actorId: string, separator: string, reason: string) => prefix
        + (shouldRedact(id) ? 'Redacted' : actorId)
        + separator
        + (id === subjectId ? reason : REDACTED_TEXT),
    );
  });

  return root;
}

/**
 * Collects all personal data of one user into a single document, for GDPR
 * access requests (Art. 15) and data portability (Art. 20).
 *
 * Only data about the user is exported. Sales made by an organ the user is a
 * member of are not, since those hold other people's purchases.
 */
export default class UserDataExportService extends WithManager {
  /**
   * Collects the user's data and redacts references and free text about other people.
   * @param user - The user to export, with `memberUser` loaded (see {@link UserService.getOptions}).
   * @param roles - The roles the user has, as given by the role manager.
   */
  public async getUserDataExport(user: User, roles: Role[]): Promise<UserDataExportResponse> {
    const [
      termsOfService, authenticators, organs, settings,
      notificationPreferences, transactions, createdTransactions, sales,
      transfers, payoutRequests, paymentRequests, auditLog, createdPaymentRequests, wrapped,
      balance, deposits, notifications, unsentNotifications, apiKeys, quickBuySpots,
    ] = await Promise.all([
      new TermsOfServiceService(this.manager).getUserTosResponse(user),
      new UserService(this.manager).getAuthenticatorStatus(user.id),
      this.manager.find(OrganMembership, { where: { userId: user.id }, relations: { organ: true } }),
      new UserSettingsStore().getAllSettings(user.id),
      new UserNotificationPreferenceService(this.manager).getUserNotificationPreferences({ userId: user.id }),
      this.getPurchases(user),
      this.getCreatedTransactions(user),
      this.getSales(user),
      new TransferService(this.manager).getTransfers({}, {}, user).then(([records]) => records),
      new PayoutRequestService(this.manager).getPayoutRequests({ requestedById: user.id }).then(([records]) => records),
      new PaymentRequestService(this.manager).getPaymentRequests({ forId: user.id }).then(([records]) => records),
      this.getAuditLog(user),
      this.getCreatedPaymentRequests(user),
      this.manager.find(Wrapped, {
        where: { userId: user.id },
        relations: { organs: { organ: true } },
        order: { year: 'DESC' },
      }),
      new BalanceService(this.manager).getBalance(user.id),
      this.manager.find(StripeDeposit, {
        where: { to: { id: user.id } },
        relations: { stripePaymentIntent: { paymentIntentStatuses: true } },
        order: { createdAt: 'DESC', id: 'DESC' },
      }),
      this.getNotifications(user),
      this.getUnsentNotifications(user),
      this.getCreatedApiKeys(user),
      this.manager.find(QuickBuySpot, {
        where: { userId: user.id },
        order: { pointOfSaleId: 'ASC', spot: 'ASC', id: 'ASC' },
      }),
    ]);

    const response: UserDataExportResponse = {
      exportedAt: new Date().toISOString(),
      user: UserService.asUserResponse(user, true, termsOfService.status),
      authenticators,
      roles: roles.map((role) => role.name),
      organs: organs.map((membership) => UserService.asBaseUserResponse(membership.organ, false)),
      settings: UserSettingsStore.asUserSettingsResponse(settings),
      notificationPreferences: notificationPreferences.map((p) => UserNotificationPreferenceService.asUserNotificationPreferenceResponse(p)),
      termsOfService,
      balance,
      transactions,
      createdTransactions,
      sales,
      transfers: transfers.map((transfer) => TransferService.asTransferResponse(transfer)),
      payoutRequests: payoutRequests.map((payoutRequest) => PayoutRequestService.asPayoutRequestResponse(payoutRequest)),
      deposits: deposits.map((deposit) => StripeService.asStripeDepositResponse(deposit)),
      paymentRequests: paymentRequests.map((req) => PaymentRequestService.asBasePaymentRequestResponse(req)),
      auditLog,
      createdPaymentRequests,
      wrapped: wrapped.map((w) => WrappedService.asWrappedResponse(w)),
      quickBuySpots: quickBuySpots.map(({
        pointOfSaleId, productId, spot, onDock,
      }) => ({
        pointOfSaleId, productId, spot, onDock,
      })),
      notifications,
      unsentNotifications,
      apiKeys,
    };

    return redactOtherUsers(response, user.id, (ids) => this.lookupUserTypes(ids));
  }

  private async lookupUserTypes(ids: number[]): Promise<Map<number, UserType>> {
    const rows = await this.manager.find(User, {
      ...UserService.getOptions({ id: ids, allowDeleted: true, allowPos: true, allowApiKey: true }),
      relations: {}, select: { id: true, type: true },
    });
    return new Map(rows.map((row) => [row.id, row.type]));
  }

  /**
   * All transactions in which the user is the buyer, newest first, with their products.
   * Loads them in one query and computes prices from the loaded product revisions, so
   * that a user with thousands of transactions does not cause a query per transaction.
   */
  private async getPurchases(user: User): Promise<TransactionResponse[]> {
    const transactions = await this.manager.find(Transaction, {
      ...TransactionService.getOptions({ fromId: user.id }),
      // Include soft-deleted products and containers, which old transactions still reference.
      withDeleted: true,
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    if (transactions.length === 0) return [];
    transactions.forEach((transaction) => TransactionService.sortSubTransactions(transaction));

    const paidByTerminal = new Set((await this.manager.createQueryBuilder(TerminalPayment, 'payment')
      .innerJoin('payment.finalTransaction', 'transaction')
      .where('transaction.fromId = :userId', { userId: user.id })
      .select('transaction.id', 'id')
      .getRawMany<{ id: number }>()).map((row) => Number(row.id)));

    return transactions.map((transaction) => TransactionService.asTransactionResponse(
      transaction, paidByTerminal.has(transaction.id),
    ));
  }

  /**
   * Minimal view of transactions the user rang up for someone else, newest first.
   * Omits buyer and product rows so other people's purchases are not exposed.
   */
  private async getCreatedTransactions(user: User): Promise<ExportedMinimalTransactionResponse[]> {
    const transactions = await this.manager.find(Transaction, {
      where: {
        createdBy: { id: user.id },
        from: { id: Not(user.id) },
      },
      relations: {
        pointOfSale: { pointOfSale: true },
        subTransactions: {
          subTransactionRows: {
            product: true,
          },
        },
      },
      // Include soft-deleted products and points of sale referenced by historical rows.
      withDeleted: true,
      order: { createdAt: 'DESC', id: 'DESC' },
    });

    return transactions.map((transaction) => {
      const total = transaction.subTransactions.reduce(
        (txSum, sub) => txSum.add(sumSubTransactionRows(sub.subTransactionRows)),
        dinero({ amount: 0 }),
      );
      return {
        id: transaction.id,
        createdAt: transaction.createdAt.toISOString(),
        pointOfSale: PointOfSaleService.asBasePointOfSaleResponse(transaction.pointOfSale),
        totalPriceInclVat: { ...total.toObject() } as DineroObject,
      };
    });
  }

  /**
   * Minimal view of sub-transactions credited to the user as container owner from
   * someone else's purchase, newest first. Omits buyer and product rows.
   */
  private async getSales(user: User): Promise<ExportedMinimalTransactionResponse[]> {
    const subTransactions = await this.manager.find(SubTransaction, {
      where: {
        to: { id: user.id },
        transaction: { from: { id: Not(user.id) } },
      },
      relations: {
        transaction: { pointOfSale: { pointOfSale: true } },
        subTransactionRows: {
          product: true,
        },
      },
      // Include soft-deleted products and points of sale referenced by historical rows.
      withDeleted: true,
      order: { createdAt: 'DESC', id: 'DESC' },
    });

    return subTransactions.map((sub) => ({
      id: sub.id,
      createdAt: sub.transaction.createdAt.toISOString(),
      pointOfSale: PointOfSaleService.asBasePointOfSaleResponse(sub.transaction.pointOfSale),
      totalPriceInclVat: { ...sumSubTransactionRows(sub.subTransactionRows).toObject() } as DineroObject,
    }));
  }

  /**
   * Financial mutations recorded with the user as actor, newest first.
   * Omits `changes` and the eager `actor` relation so other people's data is not leaked.
   */
  private async getAuditLog(user: User): Promise<ExportedAuditLogEntryResponse[]> {
    const entries = await this.manager.find(AuditLogEntry, {
      where: { actor: { id: user.id } },
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        createdAt: true,
      },
      loadEagerRelations: false,
      order: { createdAt: 'DESC', id: 'DESC' },
    });

    return entries.map((entry) => ({
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? undefined,
      createdAt: entry.createdAt.toISOString(),
    }));
  }

  /** Sent notifications are left out, because the notification log already has them. */
  private async getUnsentNotifications(user: User): Promise<ExportedUnsentNotificationResponse[]> {
    const tasks = await this.manager.find(Task, {
      where: { recipientId: user.id, status: Not(TaskStatus.Completed) },
      order: { id: 'DESC' },
    });

    return tasks.map((task) => ({
      type: task.notificationType,
      handler: task.notificationChannel,
      status: task.status,
      createdAt: task.createdAt.toISOString(),
    }));
  }

  /**
   * Notifications sent to the user, newest first. The log only holds the type and
   * channel of each notification, not its content.
   */
  private async getNotifications(user: User): Promise<ExportedNotificationLogResponse[]> {
    const logs = await this.manager.find(NotificationLog, {
      where: { user: { id: user.id } },
      order: { createdAt: 'DESC', id: 'DESC' },
    });

    return logs.map((log) => ({
      type: log.type,
      handler: log.handler ?? undefined,
      createdAt: log.createdAt.toISOString(),
    }));
  }

  /**
   * API keys created by the user, newest first. Revoking deletes a key, so for a revoked one only
   * the audit log entries are left.
   */
  private async getCreatedApiKeys(user: User): Promise<ExportedApiKeyResponse[]> {
    const apiKeys = await this.manager.find(ApiKey, {
      where: { createdById: user.id }, order: { createdAt: 'DESC', id: 'DESC' },
    });
    return apiKeys.map(({ id, name, createdAt }) => ({ id, name, createdAt: createdAt.toISOString() }));
  }

  /**
   * Payment requests created by the user for another account, newest first.
   * The `for` reference is redacted by {@link redactOtherUsers} when it is a natural person.
   */
  private async getCreatedPaymentRequests(user: User): Promise<ExportedPaymentRequestResponse[]> {
    const requests = await this.manager.find(PaymentRequest, {
      where: {
        createdBy: { id: user.id },
        for: { id: Not(user.id) },
      },
      relations: { for: true },
      order: { createdAt: 'DESC' },
    });

    return requests.map((req) => ({
      uuid: req.id,
      createdAt: req.createdAt.toISOString(),
      amount: req.amount.toObject() as DineroObject,
      status: req.status,
      description: req.description,
      for: UserService.asBaseUserResponse(req.for, false),
    }));
  }
}
