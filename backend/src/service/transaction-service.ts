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
 * This is the module page of the transaction-service.
 *
 * @module transactions
 */

import { Brackets, FindOptionsRelations, In, IsNull, SelectQueryBuilder } from 'typeorm';
import dinero from 'dinero.js';
import { RequestWithToken } from '../middleware/token-middleware';
import {
  BaseTransactionResponse,
  SubTransactionResponse,
  SubTransactionRowResponse,
  TransactionResponse,
} from '../controller/response/transaction-response';
import Transaction from '../entity/transactions/transaction';
import SubTransaction from '../entity/transactions/sub-transaction';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import {
  parseContainerToBaseResponse,
  parsePOSToBasePOS,
  parseProductToBaseResponse,
  parseUserToBaseResponse,
} from '../helpers/revision-to-response';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import WebSocketService from './websocket-service';
import { getConfiguredLogger } from '../helpers/logging';
import {
  SubTransactionRequest,
  SubTransactionRowRequest,
  TransactionRequest,
} from '../controller/request/transaction-request';
import User, { UserType } from '../entity/user/user';
import TermsOfServiceService from './terms-of-service-service';
import ContainerRevision from '../entity/container/container-revision';
import SubTransactionRow from '../entity/transactions/sub-transaction-row';
import ProductRevision from '../entity/product/product-revision';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import OrganMembership from '../entity/organ/organ-membership';
import AssignedRole from '../entity/rbac/assigned-role';
import RoleUserType from '../entity/rbac/role-user-type';
import { SELLER_ROLE } from '../rbac/default-roles';
import { DineroObjectRequest } from '../controller/request/dinero-request';
import { DineroObjectResponse } from '../controller/response/dinero-response';
import BalanceService from './balance-service';
import DebtorService from './debtor-service';
import { asDate, asNumber } from '../helpers/validators';
import { maxPagination, PaginationParameters } from '../helpers/pagination';
import { toMySQLString, utcToDate } from '../helpers/timestamps';
import WithManager, { runInTransaction } from '../database/with-manager';
import { afterCommit } from '../subscriber/after-commit-subscriber';
import ProductService from './product-service';
import { convertToPositional } from '../helpers/params';
import {
  FinancialMutationCursor, FinancialMutationKeyset, financialMutationKeyset,
} from '../helpers/financial-mutation-cursor';
import UserService from './user-service';
import DineroFactory from 'dinero.js';
import { InsufficientBalanceError, InvalidInputError, NotFoundError, TerminalPaidTransactionError } from '../errors';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';

export interface TransactionFilterParameters {
  transactionId?: number | number[],
  fromId?: number,
  createdById?: number,
  toId?: number,
  pointOfSaleId?: number,
  pointOfSaleRevision?: number,
  containerId?: number,
  containerRevision?: number,
  productId?: number,
  productRevision?: number,
  fromDate?: Date,
  tillDate?: Date,
  invoiceId?: number,
  excludeById?: number,
  excludeFromId?: number,
}

/**
 * Reason why {@link TransactionService.verifyTransaction} rejected a transaction due to
 * point-of-sale authorization rules.
 */
export type TransactionVerificationFailureReason =
  | 'POS_REQUIRES_AUTHENTICATION'
  | 'NOT_POS_CASHIER';

/**
 * Context object to cache loaded entities and calculated values during transaction processing
 */
export interface TransactionContext {
  users: Map<number, User>;
  pointOfSale?: PointOfSaleRevision;
  containers: Map<string, ContainerRevision>;
  products: Map<string, ProductRevision>;
  totalCost?: Dinero.Dinero;
  subTransactionCosts?: Map<number, Dinero.Dinero>; // Indexed by subtransaction index
}

export function parseGetTransactionsFilters(req: RequestWithToken): TransactionFilterParameters {
  if ((req.query.pointOfSaleRevision && !req.query.pointOfSaleId)
    || (req.query.containerRevision && !req.query.containerId)
    || (req.query.productRevision && !req.query.productId)) {
    throw new InvalidInputError('Cannot filter on a revision, when there is no id given');
  }

  const filters: TransactionFilterParameters = {
    transactionId: QueryFilter.extractUndefinedNumberOrArray(req.query.transactionId),
    fromId: asNumber(req.query.fromId),
    createdById: asNumber(req.query.createdById),
    toId: asNumber(req.query.toId),
    pointOfSaleId: asNumber(req.query.pointOfSaleId),
    pointOfSaleRevision: asNumber(req.query.pointOfSaleRevision),
    containerId: asNumber(req.query.containerId),
    containerRevision: asNumber(req.query.containerRevision),
    productId: asNumber(req.query.productId),
    productRevision: asNumber(req.query.productRevision),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    invoiceId: asNumber(req.query.invoiceId),
    excludeById: asNumber(req.query.excludeById),
    excludeFromId: asNumber(req.query.excludeFromId),
  };

  return filters;
}

/**
 * Thrown when updating or deleting a transaction that has rows on an invoice:
 * either would delete those rows and with them the invoice links.
 */
export class InvoicedTransactionError extends Error {
  public constructor(id: number) {
    super(`Transaction ${id} has invoiced rows and cannot be modified.`);
    this.name = 'InvoicedTransactionError';
  }
}

/**
 * Thrown when a transaction request fails verification. `reason` is set when the
 * point of sale rules refused it; otherwise the request itself is invalid.
 */
export class InvalidTransactionError extends Error {
  public constructor(public readonly reason?: TransactionVerificationFailureReason) {
    super(reason ? `Transaction refused: ${reason}.` : 'Invalid transaction.');
    this.name = 'InvalidTransactionError';
  }
}

export default class TransactionService extends WithManager {
  /**
   * Gets total cost of a transaction with values stored in the database
   * @returns {DineroObject.model} - the total cost of a transaction
   * @param rows
   * @param productMap - Optional map of pre-loaded products to avoid queries
   */
  public async getTotalCost(
    rows: SubTransactionRowRequest[],
    productMap?: Map<string, ProductRevision>,
  ): Promise<Dinero.Dinero> {
    // If product map is provided, use it; otherwise batch load all products
    let products: Map<string, ProductRevision>;

    if (productMap) {
      products = productMap;
    } else {
      // Batch load all products in a single query
      const productKeys = rows.map((row) => ({ id: row.product.id, revision: row.product.revision }));
      const uniqueProducts = Array.from(
        new Map(productKeys.map((p) => [`${p.id}-${p.revision}`, p])).values(),
      );

      if (uniqueProducts.length === 0) {
        return dinero({ amount: 0 });
      }

      // Batch load all products in parallel using Promise.all
      const allProducts = await Promise.all(
        uniqueProducts.map(async (p) => {
          const options = await ProductService.getOptions({
            productRevision: p.revision,
            productId: p.id,
            allowDeleted: true,
          });
          return this.manager.findOne(ProductRevision, options);
        }),
      );

      // Filter out null results
      const validProducts = allProducts.filter((p): p is ProductRevision => p !== null);

      products = new Map();
      validProducts.forEach((product) => {
        products.set(`${product.productId}-${product.revision}`, product);
      });
    }

    // Calculate total cost in a single pass using reduce
    return rows.reduce((total, row) => {
      const key = `${row.product.id}-${row.product.revision}`;
      const product = products.get(key);
      if (!product) {
        return total; // Skip missing products instead of adding 0
      }
      return total.add(product.priceInclVat.multiply(row.amount));
    }, dinero({ amount: 0 }));
  }

  /**
   * Verifies whether a user has a sufficient balance to complete the transaction
   * @param {TransactionRequest.model} req - the transaction request to verify
   * @param totalCost - Optional pre-calculated total cost to avoid recalculation
   * @returns {boolean} - whether user's balance is ok or not
   */
  public async verifyBalance(req: TransactionRequest, totalCost?: Dinero.Dinero): Promise<boolean> {
    let cost: Dinero.Dinero;

    if (totalCost) {
      cost = totalCost;
    } else {
      const rows: SubTransactionRowRequest[] = [];
      req.subTransactions.forEach((sub) => sub.subTransactionRows.forEach((row) => rows.push(row)));
      cost = await this.getTotalCost(rows);
    }

    // get user balance and compare
    const userBalance = dinero((await new BalanceService(this.manager).getBalance(req.from)).amount);

    // return whether user balance is sufficient to complete the transaction
    return userBalance.greaterThanOrEqual(cost);
  }

  /**
   * Tests whether a dinero request equals a dinero object
   * @param {DineroObjectRequest.model} req - dinero request
   * @param {DineroObject.model} din - dinero object
   * @returns {boolean} - equality of the parameters
   */
  public static dineroEq(req: DineroObjectRequest, din: Dinero.Dinero): boolean {
    const price = dinero(req);
    return price.equalsTo(din);
  }

  /**
   * Verifies whether a sub transaction row within a sub transaction is valid (using context)
   * @param {SubTransactionRowRequest.model} req - the sub transaction row request to verify
   * @param container
   * @param context - transaction context with loaded entities
   * @param allowDeleted - whether the product may be soft-deleted
   * @returns {boolean} - whether sub transaction row is ok or not
   */
  private async verifySubTransactionRow(
    req: SubTransactionRowRequest,
    container: ContainerRevision,
    context: TransactionContext,
    allowDeleted = false,
  ): Promise<boolean> {
    // check if fields provided in subtransactionrow
    if (!req.product || !req.totalPriceInclVat
      || !req.amount || req.amount <= 0 || !Number.isInteger(req.amount)) {
      return false;
    }

    // check if product is in the container
    if (!container.products.some((product) => product.product
      && (allowDeleted || product.product.deletedAt == null)
      && product.product.id === req.product.id
      && product.revision === req.product.revision)) {
      return false;
    }

    // check if product exists using context
    const productKey = `${req.product.id}-${req.product.revision}`;
    const product = context.products.get(productKey);
    if (!product) {
      return false;
    }

    // check whether the request price corresponds to the database price using cached product
    const cost = await this.getTotalCost([req], context.products);
    return TransactionService.dineroEq(req.totalPriceInclVat, cost);
  }


  /**
   * Verifies whether a sub transaction within a transaction is valid (using context)
   * @param {SubTransactionRequest.model} req - the sub transaction request to verify
   * @param {PointOfSaleRevision.model} pointOfSale - the point of sale in the request
   * @param context - transaction context with loaded entities
   * @param isUpdate
   * @param allowDeleted - whether the products may be soft-deleted
   * @returns {boolean} - whether sub transaction is ok or not
   */
  private async verifySubTransaction(
    req: SubTransactionRequest,
    pointOfSale: PointOfSaleRevision,
    context: TransactionContext,
    isUpdate?: boolean,
    allowDeleted = false,
  ): Promise<boolean> {
    // check if fields provided in the transaction
    if (!req.to || !req.container || !req.totalPriceInclVat
      || !req.subTransactionRows || req.subTransactionRows.length === 0) {
      return false;
    }

    // check if container is in the point of sale
    if (!pointOfSale.containers.some((container) => container.container && container.container.id === req.container.id
      && container.revision === req.container.revision)) {
      return false;
    }

    // check if to user exists using context
    const user = context.users.get(req.to);
    if (!user || (!isUpdate && !user.active)) {
      return false;
    }

    // check whether the request price corresponds to the database price using cached products
    const rows: SubTransactionRowRequest[] = [];
    req.subTransactionRows.forEach((row) => rows.push(row));
    const cost = await this.getTotalCost(rows, context.products);
    if (!TransactionService.dineroEq(req.totalPriceInclVat, cost)) {
      return false;
    }

    // get container from context
    const containerKey = `${req.container.id}-${req.container.revision}`;
    const container = context.containers.get(containerKey);
    if (!container) {
      return false;
    }

    // check whether the to user is the container owner
    if (container.container.owner.id !== req.to) {
      return false;
    }

    // verify subtransaction rows using context
    const verification = await Promise.all(req.subTransactionRows.map(
      async (row) => this.verifySubTransactionRow(row, container, context, allowDeleted),
    ));

    return !verification.includes(false);
  }


  /**
   * Returns whether a user is allowed to ring up purchases for other users on the given POS.
   * Owners, the POS's dedicated account, members of the owning organ, and users holding any
   * of the POS's `cashierRoles` are authorized.
   */
  public async isAuthorizedForPos(user: User, pos: PointOfSale): Promise<boolean> {
    if (user.id === pos.owner.id) {
      return true;
    }

    if (pos.user && user.id === pos.user.id) {
      return true;
    }

    const organMembership = await this.manager.findOne(OrganMembership, {
      where: { organId: pos.owner.id, userId: user.id },
    });
    if (organMembership) {
      return true;
    }

    if (!pos.cashierRoles || pos.cashierRoles.length === 0) {
      return false;
    }

    const cashierRoleIds = pos.cashierRoles.map((role) => role.id);
    const assignedRole = await this.manager.findOne(AssignedRole, {
      where: { userId: user.id, roleId: In(cashierRoleIds) },
    });
    if (assignedRole) {
      return true;
    }

    const roleUserType = await this.manager.findOne(RoleUserType, {
      where: { userType: user.type, roleId: In(cashierRoleIds) },
    });
    if (roleUserType) {
      return true;
    }

    if (pos.cashierRoles.some((role) => role.systemDefault && role.name === SELLER_ROLE)) {
      const anyOrganMembership = await this.manager.findOne(OrganMembership, {
        where: { userId: user.id, organ: { deleted: false, type: UserType.ORGAN } },
      });
      if (anyOrganMembership) {
        return true;
      }
    }

    return false;
  }

  /**
   * Verifies `PointOfSale.useAuthentication` and `PointOfSale.cashierRoles` rules for a
   * transaction creation or validation request.
   *
   * On `useAuthentication: true` POSs, non-self purchases require authentication bound to
   * that POS (`posTokenPosId === pointOfSale.pointOfSaleId`) with `createdBy === actor.id`
   * (so authenticated `AuthorizedBuyer`s can still buy on another user's or organ's name),
   * or the POS's dedicated account / `LOCAL_ADMIN`.
   *
   * On `useAuthentication: false` POSs, non-self purchases require `isAuthorizedForPos`.
   */
  private async verifyPosAuthorization(
    pointOfSale: PointOfSaleRevision,
    fromId: number,
    createdById: number,
    context: TransactionContext,
    actor?: User,
    posTokenPosId?: number,
  ): Promise<{ allowed: boolean; reason?: TransactionVerificationFailureReason }> {
    const dbActor = actor
      ? (context.users.get(actor.id) ?? await this.manager.findOne(User, UserService.getOptions({ id: actor.id, allowPos: true })))
      : undefined;

    if (actor && !dbActor) {
      return {
        allowed: false,
        reason: pointOfSale.useAuthentication ? 'POS_REQUIRES_AUTHENTICATION' : 'NOT_POS_CASHIER',
      };
    }

    if (dbActor?.type === UserType.LOCAL_ADMIN) {
      return { allowed: true };
    }

    const isSelfPurchase = dbActor
      ? dbActor.id === fromId && fromId === createdById
      : fromId === createdById;

    if (isSelfPurchase) {
      return { allowed: true };
    }

    if (pointOfSale.useAuthentication) {
      const hasMatchingPosToken = posTokenPosId !== undefined
        && posTokenPosId === pointOfSale.pointOfSaleId
        && dbActor !== undefined
        && dbActor.id === createdById;
      const isDedicatedPosUser = dbActor !== undefined
        && pointOfSale.pointOfSale.user !== undefined
        && pointOfSale.pointOfSale.user !== null
        && dbActor.id === pointOfSale.pointOfSale.user.id;

      if (!hasMatchingPosToken && !isDedicatedPosUser) {
        return { allowed: false, reason: 'POS_REQUIRES_AUTHENTICATION' };
      }
      return { allowed: true };
    }

    const createdByUser = context.users.get(createdById);
    if (!createdByUser || !(await this.isAuthorizedForPos(createdByUser, pointOfSale.pointOfSale))) {
      return { allowed: false, reason: 'NOT_POS_CASHIER' };
    }

    if (dbActor && dbActor.id !== createdByUser.id
      && !(await this.isAuthorizedForPos(dbActor, pointOfSale.pointOfSale))) {
      return { allowed: false, reason: 'NOT_POS_CASHIER' };
    }

    return { allowed: true };
  }

  /**
   * Verifies whether a transaction is valid and returns context with loaded entities
   * @param {TransactionRequest.model} req - the transaction request to verify
   * @param isUpdate - whether this verification is for updating an existing transaction
   * @param actor - optional authenticated caller initiating the transaction
   * @param posTokenPosId - optional `posId` claim from a POS-bound lesser JWT
   * @param verifyOptions - optional verification flags
   * @param verifyOptions.skipPosAuthorization - do not check who may sell at the point of sale
   * @param verifyOptions.allowDeletedCatalogue - accept a point of sale, containers and products
   * that were soft-deleted since, for a sale that has already been paid
   * @returns {Promise<{valid: boolean, context?: TransactionContext, reason?: TransactionVerificationFailureReason}>}
   */
  public async verifyTransaction(
    req: TransactionRequest,
    isUpdate?: boolean,
    actor?: User,
    posTokenPosId?: number,
    verifyOptions?: { skipPosAuthorization?: boolean, allowDeletedCatalogue?: boolean },
  ): Promise<{ valid: boolean; context?: TransactionContext; reason?: TransactionVerificationFailureReason }> {
    const context: TransactionContext = {
      users: new Map(),
      containers: new Map(),
      products: new Map(),
    };

    // check fields provided in the transaction
    if (!req.from || !req.createdBy
      || !req.subTransactions || req.subTransactions.length === 0
      || !req.pointOfSale || !req.totalPriceInclVat) {
      return { valid: false };
    }

    // Collect all user IDs needed
    const userIds = new Set<number>([req.from, req.createdBy]);
    req.subTransactions.forEach((sub) => {
      if (sub.to) {
        userIds.add(sub.to);
      }
    });

    // Batch load all users
    const users = await this.manager.find(User, UserService.getOptions({
      id: Array.from(userIds), allowDeleted: true, allowPos: true,
    }));
    if (users.length !== userIds.size
      || (!isUpdate && (!users.every((user) => user.active)
        || !await new TermsOfServiceService(this.manager).haveUsersAcceptedCurrent(users)))) {
      return { valid: false };
    }

    users.forEach((user) => context.users.set(user.id, user));

    const fromUser = context.users.get(req.from);
    if (!fromUser || fromUser.type === UserType.ORGAN) {
      return { valid: false };
    }

    // A buyer can never be one of the sellers. Containers created through the API are owned by
    // organs, which cannot buy, but legacy containers may still be owned by regular users.
    if (req.subTransactions.some((sub) => sub.to === req.from)) {
      return { valid: false };
    }

    // Collect all product IDs/revisions for batch loading
    const rows: SubTransactionRowRequest[] = [];
    req.subTransactions.forEach((sub) => sub.subTransactionRows.forEach((row) => rows.push(row)));

    // Batch load all products in parallel using Promise.all
    const productKeys = rows.map((row) => ({ id: row.product.id, revision: row.product.revision }));
    const uniqueProducts = Array.from(
      new Map(productKeys.map((p) => [`${p.id}-${p.revision}`, p])).values(),
    );

    if (uniqueProducts.length > 0) {
      const allProducts = await Promise.all(
        uniqueProducts.map(async (p) => {
          const options = await ProductService.getOptions({
            productRevision: p.revision,
            productId: p.id,
            allowDeleted: true,
          });
          return this.manager.findOne(ProductRevision, options);
        }),
      );

      // Filter out null results and add to context
      allProducts
        .filter((p): p is ProductRevision => p !== null)
        .forEach((product) => {
          context.products.set(`${product.productId}-${product.revision}`, product);
        });
    }

    // Calculate total cost using loaded products
    const cost = await this.getTotalCost(rows, context.products);
    context.totalCost = cost;
    if (!TransactionService.dineroEq(req.totalPriceInclVat, cost)) {
      return { valid: false };
    }

    // Calculate cost per subtransaction and cache in context
    context.subTransactionCosts = new Map<number, Dinero.Dinero>();
    req.subTransactions.forEach((sub, index) => {
      const subRows = sub.subTransactionRows;
      const subCost = subRows.reduce((total, row) => {
        const productKey = `${row.product.id}-${row.product.revision}`;
        const product = context.products.get(productKey);
        if (product) {
          return total.add(product.priceInclVat.multiply(row.amount));
        }
        return total;
      }, dinero({ amount: 0 }));
      context.subTransactionCosts.set(index, subCost);
    });

    const allowDeleted = verifyOptions?.allowDeletedCatalogue ?? false;
    const notDeleted = allowDeleted ? {} : { deletedAt: IsNull() };

    // Load point of sale
    const pointOfSale = await this.manager.findOne(PointOfSaleRevision, {
      withDeleted: allowDeleted,
      where: {
        revision: req.pointOfSale.revision,
        pointOfSale: { id: req.pointOfSale.id, ...notDeleted },
      },
      relations: {
        pointOfSale: {
          owner: true,
          user: true,
          cashierRoles: true,
        },
        containers: true,
      },
    });

    if (!pointOfSale) {
      return { valid: false };
    }
    context.pointOfSale = pointOfSale;

    // Load all containers
    const containerKeys = req.subTransactions.map((sub) => ({
      id: sub.container.id,
      revision: sub.container.revision,
    }));
    const uniqueContainers = Array.from(
      new Map(containerKeys.map((c) => [`${c.id}-${c.revision}`, c])).values(),
    );

    // Batch load all containers in parallel using Promise.all
    const allContainers = await Promise.all(
      uniqueContainers.map(async ({ id, revision }) => {
        return this.manager.findOne(ContainerRevision, {
          withDeleted: allowDeleted,
          where: {
            revision,
            container: { id, ...notDeleted },
          },
          relations: {
            container: true,
            products: true,
          },
        });
      }),
    );

    // Filter out null results and add to context
    allContainers
      .filter((c): c is ContainerRevision => c !== null)
      .forEach((container) => {
        context.containers.set(`${container.containerId}-${container.revision}`, container);
      });

    // Verify subtransactions using context
    const verification = await Promise.all(req.subTransactions.map(
      async (sub) => this.verifySubTransaction(sub, pointOfSale, context, isUpdate, allowDeleted),
    ));

    if (verification.includes(false)) {
      return { valid: false };
    }

    if (!isUpdate && !verifyOptions?.skipPosAuthorization) {
      const posAuth = await this.verifyPosAuthorization(
        pointOfSale, req.from, req.createdBy, context, actor, posTokenPosId,
      );
      if (!posAuth.allowed) {
        return { valid: false, reason: posAuth.reason };
      }
    }

    return { valid: true, context };
  }

  /**
   * Creates a transaction from a transaction request
   * @param {TransactionRequest.model} req - the transaction request to cast
   * @param context - transaction context with loaded entities (required)
   * @returns {Transaction.model} - the transaction
   */
  public async asTransaction(
    req: TransactionRequest,
    context: TransactionContext,
  ): Promise<Transaction | undefined> {
    if (!req) {
      return undefined;
    }

    const transaction = new Transaction();

    // get users from context
    transaction.from = context.users.get(req.from);
    transaction.createdBy = context.users.get(req.createdBy);

    // set subtransactions using context
    transaction.subTransactions = await Promise.all(req.subTransactions.map(
      async (subTransaction) => this.asSubTransaction(subTransaction, context),
    ));

    // get point of sale revision from context
    transaction.pointOfSale = context.pointOfSale;

    return transaction;
  }

  /**
   * Transform an existing subtransactionrow into a request
   */
  public asSubTransactionRowRequest(t: SubTransactionRow): SubTransactionRowRequest {
    const totalPriceInclVat = t.product.priceInclVat.multiply(t.amount);
    return {
      amount: t.amount,
      totalPriceInclVat: totalPriceInclVat.toObject(),
      product: {
        id: t.product.productId,
        revision: t.product.revision,
      },
    };
  }

  /**
   * Transform an existing subtransaction into a request
   */
  public asSubTransactionRequest(t: SubTransaction): SubTransactionRequest {
    const subTransactionRows = t.subTransactionRows.map((r) => this.asSubTransactionRowRequest(r));
    const totalPriceInclVat = subTransactionRows.reduce(
      (total, curr) => total.add(DineroFactory(curr.totalPriceInclVat)),
      DineroFactory(),
    );
    return {
      totalPriceInclVat: totalPriceInclVat.toObject(),
      to: t.to.id,
      container: {
        id: t.container.containerId,
        revision: t.container.revision,
      },
      subTransactionRows,
    };
  }

  /**
   * Transform an existing transaction into a request
   */
  public asTransactionRequest(t: Transaction): TransactionRequest {
    const subTransactions = t.subTransactions.map((s) => this.asSubTransactionRequest(s));
    const totalPriceInclVat = subTransactions.reduce(
      (total, curr) => total.add(DineroFactory(curr.totalPriceInclVat)),
      DineroFactory(),
    );
    return {
      from: t.from.id,
      createdBy: t.createdBy.id,
      totalPriceInclVat: totalPriceInclVat.toObject(),
      pointOfSale: {
        id: t.pointOfSale.pointOfSaleId,
        revision: t.pointOfSale.revision,
      },
      subTransactions,
    };
  }


  /**
   * Creates a transaction response from a transaction (using cached cost)
   * @returns {TransactionResponse.model} - the transaction response
   * @param transaction
   * @param totalCost - Optional pre-calculated total cost
   * @param context - Optional transaction context with cached entities and costs
   * @param paidByTerminal - Optional known terminal payment status, looked up if omitted
   */
  public async asTransactionResponse(
    transaction: Transaction,
    totalCost?: Dinero.Dinero,
    context?: TransactionContext,
    paidByTerminal?: boolean,
  ): Promise<TransactionResponse | undefined> {
    if (!transaction) {
      return undefined;
    }

    // Use cached cost if provided, otherwise calculate
    let cost: Dinero.Dinero;
    if (totalCost) {
      cost = totalCost;
    } else {
      const rows: SubTransactionRowRequest[] = [];
      transaction.subTransactions.forEach(
        (sub) => sub.subTransactionRows.forEach((row) => rows.push(
          {
            product: {
              id: row.product.product.id,
              revision: row.product.revision,
            },
            amount: row.amount,
            totalPriceInclVat: undefined,
          } as SubTransactionRowRequest,
        )),
      );
      cost = await this.getTotalCost(rows);
    }

    // Use cached subtransaction costs from context if available
    const subTransactionCosts = context?.subTransactionCosts;
    const subTransactions = await Promise.all(transaction.subTransactions.map(
      async (subTransaction, index) => {
        const cachedSubCost = subTransactionCosts?.get(index);
        return this.asSubTransactionResponse(subTransaction, cachedSubCost);
      },
    ));

    return {
      id: transaction.id,
      createdAt: transaction.createdAt.toISOString(),
      updatedAt: transaction.updatedAt.toISOString(),
      from: parseUserToBaseResponse(transaction.from, false),
      createdBy: parseUserToBaseResponse(transaction.createdBy, false),
      subTransactions,
      pointOfSale: parsePOSToBasePOS(transaction.pointOfSale, false),
      totalPriceInclVat: { ...cost.toObject() } as DineroObjectResponse,
      paidByTerminal: paidByTerminal ?? await this.isPaidByTerminal(transaction.id),
    } as TransactionResponse;
  }

  /**
   * Whether the transaction was paid with a card terminal. The payment is already captured
   * by Stripe, so such a transaction must not be edited or deleted.
   * @param id - the id of the transaction
   */
  public async isPaidByTerminal(id: number): Promise<boolean> {
    // Referenced by name, importing the entity here causes a circular import.
    return this.manager.exists('TerminalPayment', { where: { finalTransaction: { id } } });
  }

  /**
   * Which of the given transactions were paid by card terminal.
   * @param ids - the transaction IDs to check
   * @returns the IDs of the transactions that have a terminal payment
   */
  public async getTransactionsPaidByTerminal(ids: number[]): Promise<Set<number>> {
    if (ids.length === 0) return new Set();
    const rows = await this.manager.createQueryBuilder(Transaction, 'transaction')
      .innerJoin('TerminalPayment', 'terminalPayment', 'terminalPayment.finalTransactionId = transaction.id')
      .select('transaction.id', 'id')
      .where('transaction.id IN (:...ids)', { ids })
      .getRawMany<{ id: number }>();
    return new Set(rows.map((row) => Number(row.id)));
  }

  /**
   * Creates a sub transaction from a sub transaction request
   * @param {SubTransactionRequest.model} req - the sub transaction request to cast
   * @param context - transaction context with loaded entities (required)
   * @returns {SubTransaction.model} - the sub transaction
   */
  private async asSubTransaction(
    req: SubTransactionRequest,
    context: TransactionContext,
  ): Promise<SubTransaction | undefined> {
    if (!req) {
      return undefined;
    }

    // the subtransaction
    const subTransaction = {} as SubTransaction;

    // get user from context
    subTransaction.to = context.users.get(req.to);

    // get container revision from context
    const containerKey = `${req.container.id}-${req.container.revision}`;
    subTransaction.container = context.containers.get(containerKey);

    // sub transaction rows using context
    subTransaction.subTransactionRows = await Promise.all(req.subTransactionRows.map(
      async (row) => this.asSubTransactionRow(row, subTransaction, context),
    ));

    return subTransaction;
  }


  /**
   * Creates a sub transaction response from a sub transaction
   * @returns {SubTransactionResponse.model} - the sub transaction response
   * @param subTransaction
   * @param cachedCost - Optional pre-calculated cost to avoid recalculation
   */
  public async asSubTransactionResponse(
    subTransaction: SubTransaction,
    cachedCost?: Dinero.Dinero,
  ): Promise<SubTransactionResponse | undefined> {
    if (!subTransaction) {
      return undefined;
    }

    // Use cached cost if provided, otherwise calculate
    let cost: Dinero.Dinero;
    if (cachedCost) {
      cost = cachedCost;
    } else {
      // get sub transaction rows to calculate total cost
      const rows: SubTransactionRowRequest[] = [];
      subTransaction.subTransactionRows.forEach((row) => rows.push(
        {
          product: {
            id: row.product.product.id,
            revision: row.product.revision,
          },
          amount: row.amount,
          totalPriceInclVat: undefined,
        } as SubTransactionRowRequest,
      ));
      cost = await this.getTotalCost(rows);
    }

    return {
      id: subTransaction.id,
      to: parseUserToBaseResponse(subTransaction.to, false),
      container: parseContainerToBaseResponse(subTransaction.container, false),
      subTransactionRows: subTransaction.subTransactionRows.map((row) => ({
        id: row.id,
        product: parseProductToBaseResponse(row.product, false),
        amount: row.amount,
        totalPriceInclVat: row.product.priceInclVat.multiply(row.amount).toObject(),
        invoiceId: row.invoiceId ?? null,
      } as SubTransactionRowResponse)),
      totalPriceInclVat: { ...cost.toObject() } as DineroObjectResponse,
    } as SubTransactionResponse;
  }

  /**
   * Creates a sub transaction row from a sub transaction row request (using context)
   * @param {SubTransactionRowRequest.model} req - the sub transaction row request to cast
   * @param {SubTransaction.model} subTransaction - the sub transaction to connect
   * @param context - transaction context with loaded entities
   * @returns {SubTransactionRow.model} - the sub transaction row
   */
  private async asSubTransactionRow(
    req: SubTransactionRowRequest,
    subTransaction: SubTransaction,
    context: TransactionContext,
  ): Promise<SubTransactionRow | undefined> {
    if (!req) {
      return undefined;
    }

    // get product from context
    const productKey = `${req.product.id}-${req.product.revision}`;
    const product = context.products.get(productKey);
    return { product, amount: req.amount, subTransaction } as SubTransactionRow;
  }


  /**
   * Invalidates user balance cache
   * @param {TransactionResponse.model} transaction - transaction holding users to invalidate
   */
  public async invalidateBalanceCache(transaction: Transaction): Promise<void> {
    await new BalanceService(this.manager).clearBalanceCache(TransactionService.involvedUserIds(transaction));
  }

  private static involvedUserIds(transaction: Transaction): number[] {
    return [...new Set([transaction.from.id, ...transaction.subTransactions.map((sub) => sub.to.id)])];
  }

  private buildGetTransactionsQueryBase(
    params: TransactionFilterParameters = {},
  ): SelectQueryBuilder<Transaction> {
    // Extract fromDate and tillDate, as they cannot be directly passed to QueryFilter.
    const { fromDate, tillDate, ...p } = params;

    // Mapping for sub-transaction-related filters
    const subFilterMapping: FilterMapping = {
      transactionId: 'transaction.id',
      toId: 'subTransaction.toId',
      pointOfSaleId: 'transaction.pointOfSalePointOfSaleId',
      pointOfSaleRevision: 'transaction.pointOfSaleRevision',
      containerId: 'subTransaction.containerContainerId',
      containerRevision: 'subTransaction.containerRevision',
      productId: 'subTransactionRow.productProductId',
      invoiceId: 'subTransactionRow.invoice',
      productRevision: 'subTransactionRow.productRevision',
    };

    // Mapping for main transaction filters
    const mainFilterMapping: FilterMapping = {
      fromId: 'transaction.fromId',
      createdById: 'transaction.createdById',
    };

    // Build the query with all necessary joins
    const query = this.manager.createQueryBuilder(Transaction, 'transaction')
      .leftJoinAndSelect('transaction.from', 'from')
      .leftJoinAndSelect('transaction.createdBy', 'createdBy')
      .leftJoinAndSelect('transaction.pointOfSale', 'pointOfSaleRev')
      .withDeleted()
      .leftJoinAndSelect('pointOfSaleRev.pointOfSale', 'pointOfSale')
      .withDeleted()
      .leftJoin('transaction.subTransactions', 'subTransaction')
      .leftJoin('subTransaction.subTransactionRows', 'subTransactionRow')
      .leftJoin('subTransactionRow.product', 'product')
      .leftJoin('TerminalPayment', 'terminalPayment', 'terminalPayment.finalTransactionId = transaction.id')
      .addSelect('SUM(subTransactionRow.amount * product.priceInclVat)', 'value')
      .addSelect('MAX(terminalPayment.id)', 'terminalPaymentId')
      .groupBy('transaction.id')
      .addGroupBy('from.id')
      .addGroupBy('createdBy.id')
      .addGroupBy('pointOfSaleRev.pointOfSaleId')
      .addGroupBy('pointOfSaleRev.revision')
      .addGroupBy('pointOfSale.id');

    // Transaction main filters
    if (p.excludeById) {
      query.andWhere('transaction.createdById != :excludeById', { excludeById: p.excludeById });
    }
    if (p.excludeFromId) {
      query.andWhere('transaction.fromId != :excludeFromId', { excludeFromId: p.excludeFromId });
    }

    if (fromDate) {
      query.andWhere('transaction.createdAt >= :fromDate', { fromDate: toMySQLString(fromDate) });
    }
    if (tillDate) {
      query.andWhere('transaction.createdAt < :tillDate', { tillDate: toMySQLString(tillDate) });
    }

    QueryFilter.applyFilter(query, mainFilterMapping, p);
    QueryFilter.applyFilter(query, subFilterMapping, p);

    return query;
  }

  private static applyKeyset(
    query: SelectQueryBuilder<Transaction>, { createdAtSql, params, tie }: FinancialMutationKeyset,
  ): SelectQueryBuilder<Transaction> {
    if (tie === 'all') return query.andWhere(`transaction.createdAt <= (${createdAtSql})`, params);
    if (tie === 'none') return query.andWhere(`transaction.createdAt < (${createdAtSql})`, params);
    return query.andWhere(new Brackets((qb) => qb
      .where(`transaction.createdAt < (${createdAtSql})`)
      .orWhere(`transaction.createdAt = (${createdAtSql}) AND transaction.id < :mutationCursorId`)), params);
  }

  private buildGetTransactionsQuery(
    params: TransactionFilterParameters = {},
  ): SelectQueryBuilder<Transaction> {
    const query = this.buildGetTransactionsQueryBase(params);
    query.orderBy({ 'transaction.createdAt': 'DESC', 'transaction.id': 'DESC' });
    return query;
  }

  /**
   * Converts a raw transaction object to a BaseTransactionResponse
   * @param o - The raw transaction object
   * @private
   */
  private mapRawTransactionToResponse(o: any): BaseTransactionResponse {
    const value = DineroTransformer.Instance.from(o.value || 0);
    return {
      id: o.transaction_id,
      createdAt: utcToDate(o.transaction_createdAt).toISOString(),
      updatedAt: utcToDate(o.transaction_updatedAt).toISOString(),
      from: {
        id: o.from_id,
        createdAt: utcToDate(o.from_createdAt).toISOString(),
        updatedAt: utcToDate(o.from_updatedAt).toISOString(),
        firstName: o.from_firstName,
        lastName: o.from_lastName,
      },
      createdBy: o.createdBy_id ? {
        id: o.createdBy_id,
        createdAt: utcToDate(o.createdBy_createdAt).toISOString(),
        updatedAt: utcToDate(o.createdBy_updatedAt).toISOString(),
        firstName: o.createdBy_firstName,
        lastName: o.createdBy_lastName,
      } : undefined,
      pointOfSale: {
        id: o.pointOfSale_id,
        createdAt: utcToDate(o.pointOfSale_createdAt).toISOString(),
        updatedAt: utcToDate(o.pointOfSaleRev_updatedAt).toISOString(),
        name: o.pointOfSaleRev_name,
        revision: o.pointOfSaleRev_revision,
        useAuthentication: Boolean(o.pointOfSaleRev_useAuthentication),
      },
      value: value.toObject(),
      paidByTerminal: o.terminalPaymentId != null,
    };
  }

  /**
   * Returns all transactions requested with the filter
   *
   * We split the queries into two parts, instead of using a OR WHERE clause.
   * This is because "OR" queries between table indices require a full table scan.
   *
   * We use UNION to combine the two queries, and then apply the pagination.
   *
   * @param {TransactionFilterParameters} params - the filter parameters
   * @param {PaginationParameters} pagination
   * @param user - A user that is involved in all transactions
   * @param after - Only return transactions that sort after this cursor; the count ignores it
   * @private
   */
  private async getUsersTransactionQuery(
    params: TransactionFilterParameters,
    pagination: PaginationParameters,
    user: User,
    after?: FinancialMutationCursor,
  ): Promise<[BaseTransactionResponse[], number]> {
    const { take, skip } = pagination;

    // For the "from" side
    const qbFrom = this.buildGetTransactionsQueryBase({
      ...params,
      fromId: user.id,
    });

    // For the "to" side (exclude transactions already returned by the "from" side so
    // a user who is both buyer and seller on a transaction is never returned twice)
    const qbTo = this.buildGetTransactionsQueryBase({
      ...params,
      toId: user.id,
      excludeFromId: user.id,
    });

    // Convert to positional SQL and params
    const { sql: sqlFromPos, values: valsFrom } = convertToPositional(
      qbFrom.getQuery(),
      qbFrom.getParameters(),
    );
    const { sql: sqlToPos, values: valsTo } = convertToPositional(
      qbTo.getQuery(),
      qbTo.getParameters(),
    );

    const keyset = after ? financialMutationKeyset(this.manager, 'transaction', after) : undefined;
    const qbFromPage = keyset ? TransactionService.applyKeyset(qbFrom.clone(), keyset) : qbFrom;
    const qbToPage = keyset ? TransactionService.applyKeyset(qbTo.clone(), keyset) : qbTo;
    const { sql: pageSqlFrom, values: pageValsFrom } = convertToPositional(
      qbFromPage.getQuery(),
      qbFromPage.getParameters(),
    );
    const { sql: pageSqlTo, values: pageValsTo } = convertToPositional(
      qbToPage.getQuery(),
      qbToPage.getParameters(),
    );

    // Combine for UNION, use positional params
    const unionSql = `
    SELECT * FROM (
      ${pageSqlFrom}
      UNION
      ${pageSqlTo}
    ) AS merged
    ORDER BY merged.transaction_createdAt DESC, merged.transaction_id DESC
    ` + (take !== undefined && skip !== undefined ? ' LIMIT ? OFFSET ?' : '');

    const allParams = take !== undefined && skip !== undefined
      ? [...pageValsFrom, ...pageValsTo, take, skip]
      : [...pageValsFrom, ...pageValsTo];

    const countSql = `
    SELECT COUNT(*) as total FROM (
      ${sqlFromPos}
      UNION
      ${sqlToPos}
    ) AS merged
  `;
    const countParams = [...valsFrom, ...valsTo];

    const recordsRaw = await this.manager.query(unionSql, allParams);
    const [{ total }] = await this.manager.query(countSql, countParams);
    const records = recordsRaw.map(this.mapRawTransactionToResponse);

    return [records, Number(total)];
  }

  /**
   * Returns all transactions requested with the filter
   * @param {TransactionFilterParameters.model} params - the filter parameters
   * @param {PaginationParameters} pagination
   * @param {User.model} user - A user that is involved in all transactions
   * @param after - Only return transactions that sort after this cursor; the count ignores it
   * @returns {Promise<[BaseTransactionResponse[], number]>} - the transactions without sub transactions and total count
   */
  public async getTransactions(
    params: TransactionFilterParameters, pagination: PaginationParameters = {}, user?: User,
    after?: FinancialMutationCursor,
  ): Promise<[BaseTransactionResponse[], number]> {
    const { take, skip } = pagination;

    if (user) {
      return this.getUsersTransactionQuery(params, pagination, user, after);
    }

    const builder = this.buildGetTransactionsQuery(params);
    const page = after
      ? TransactionService.applyKeyset(builder.clone(), financialMutationKeyset(this.manager, 'transaction', after))
      : builder;
    const results = await Promise.all([
      page.limit(take).offset(skip).getRawMany(),
      builder.getCount(),
    ]);

    const records = results[0].map(this.mapRawTransactionToResponse);

    return [records, results[1]];
  }

  /**
   * Verify and save a purchase. The buyer is locked first, so concurrent purchases
   * cannot all pass the same balance check.
   * @param req - the transaction request to save
   * @param actor - the authenticated caller creating the transaction
   * @param posTokenPosId - the `posId` claim of a POS-bound lesser JWT, if any
   * @throws {InvalidTransactionError} when the request fails verification
   * @throws {InsufficientBalanceError} when a buyer who cannot go into debt cannot pay
   */
  public async purchase(req: TransactionRequest, actor: User, posTokenPosId?: number): Promise<Transaction> {
    return runInTransactionWithLockedUsers(this.manager, [req.from], async (manager) => {
      const service = new TransactionService(manager);
      const verification = await service.verifyTransaction(req, false, actor, posTokenPosId);
      if (!verification.valid || !verification.context) {
        throw new InvalidTransactionError(verification.reason);
      }

      const { context } = verification;
      const fromUser = context.users.get(req.from)!;
      if (!fromUser.canGoIntoDebt && !(await service.verifyBalance(req, context.totalCost))) {
        throw new InsufficientBalanceError(fromUser.id);
      }

      return service.createTransaction(req, context);
    });
  }

  /**
   * Saves a transaction to the database, the transaction request should be verified beforehand
   * @param {TransactionRequest.model} req - the transaction request to save
   * @param context - transaction context with loaded entities (required)
   * @returns {TransactionResponse.model} - the saved transaction
   */
  public async createTransaction(
    req: TransactionRequest,
    context: TransactionContext,
  ): Promise<Transaction> {
    const transaction = await this.asTransaction(req, context);

    // Use manager.save() instead of entity.save() for better batch performance
    // TypeORM will handle cascade saves more efficiently with manager.save()
    const savedTransaction = await this.manager.save(Transaction, transaction);

    if (savedTransaction.from.inactiveNotificationSend === true) {
      savedTransaction.from.inactiveNotificationSend = false;
      // Through this.manager: callers may hold a row lock on the buyer in this transaction.
      await this.manager.update(User, savedTransaction.from.id, { inactiveNotificationSend: false });
    }

    // Announce the transaction only once it is committed, so listeners never see one that is rolled back
    // or cannot be read yet. The response is built now, with this manager, which can already see it.
    // A terminal payment links its final transaction only after creation, so it cannot be paid by terminal yet.
    const transactionResponse = await this.asTransactionResponse(savedTransaction, context.totalCost, context, false);
    if (transactionResponse) {
      await afterCommit(this.manager, () => {
        // Fire-and-forget: a failed emission must not fail transaction creation.
        void WebSocketService.emitTransactionCreated(transactionResponse).catch((error) => {
          getConfiguredLogger('TransactionService').error('transaction.emit_created.failed', error);
        });
      });
    }

    return savedTransaction;
  }

  /**
   * Standard relation tree for loading a full `Transaction` entity via `find`/`findOne`.
   * @param options - Optional extra relations to load
   */
  public static getRelations(
    options?: { includeInvoice?: boolean, includePointOfSaleOwner?: boolean },
  ): FindOptionsRelations<Transaction> {
    return {
      from: true,
      createdBy: true,

      subTransactions: {
        to: true,

        subTransactionRows: {
          ...(options?.includeInvoice ? { invoice: true } : {}),
          product: {
            product: true,
            vat: true,
          },
        },

        container: {
          container: true,
        },
      },

      pointOfSale: {
        pointOfSale: options?.includePointOfSaleOwner ? { owner: true } : true,
      },
    };
  }

  /**
   * Gets a single transaction from the database by id
   * @param {integer} id - the id of the requested transaction
   * @param options - Optional extra relations to load, see {@link getRelations}
   * @returns {Transaction.model} - the requested transaction transaction
   */
  public async getSingleTransaction(
    id: number, options?: Parameters<typeof TransactionService.getRelations>[0],
  ): Promise<Transaction | undefined> {
    const transaction = await this.manager.findOne(Transaction, {
      where: { id },
      relations: TransactionService.getRelations(options),
      withDeleted: true,
    });

    return transaction ?? undefined;
  }

  private static assertNotInvoiced(transaction: Transaction): void {
    if (transaction.subTransactions.some((sub) => sub.subTransactionRows.some((row) => row.invoiceId != null))) {
      throw new InvoicedTransactionError(transaction.id);
    }
  }

  /**
   * Loads transactions with the relations needed to validate an invoice request.
   * @param ids - The transaction IDs to load.
   */
  public async getTransactionsForInvoiceValidation(ids: number[]): Promise<Transaction[]> {
    if (ids.length === 0) return [];
    return this.manager.find(Transaction, {
      where: { id: In(ids) },
      relations: {
        from: true,
        subTransactions: {
          subTransactionRows: {
            invoice: true,
            product: true,
          },
          to: true,
        },
      },
    });
  }

  /**
   * The fields of a transaction recorded in the audit log when it is changed or deleted.
   * @param transaction - the transaction, with its sub transactions loaded.
   */
  private async auditedFields(transaction: Transaction): Promise<Record<string, unknown>> {
    const response = await this.asTransactionResponse(transaction);
    return {
      fromId: transaction.from?.id,
      createdById: transaction.createdBy?.id,
      pointOfSaleId: transaction.pointOfSale?.pointOfSaleId,
      totalPriceInclVat: response?.totalPriceInclVat,
      // Sorted, because an update recreates the rows and their order is not guaranteed.
      rows: transaction.subTransactions?.flatMap((sub) => sub.subTransactionRows.map((row) => ({
        toId: sub.to?.id,
        productId: row.product?.productId,
        revision: row.product?.revision,
        amount: row.amount,
      }))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    };
  }

  /**
   * Updates a transaction in place: its sub transactions are replaced, while the
   * transaction row (and its id and creation time) is kept, so no insert
   * notifications fire again. The audit entry is written in the same transaction.
   *
   * Only the buyer and the rows can change. The request must keep the
   * original `createdBy` and point of sale revision, and cannot move the
   * transaction onto a deleted buyer.
   *
   * The old and the new buyer are locked first: the update refunds one and charges
   * the other. A buyer who cannot go into debt is checked against their balance when
   * they change or when the total goes up.
   * @param id - requested transaction id
   * @param req - new transaction request
   * @param actor - the user updating the transaction, recorded in the audit log
   * @returns the updated transaction, or undefined when the request is invalid
   * @throws {NotFoundError} when the transaction does not exist
   * @throws {TerminalPaidTransactionError} when the transaction was paid by card terminal
   * @throws {InvoicedTransactionError} when any of its rows is on an invoice
   * @throws {InsufficientBalanceError} when the buyer cannot pay the new total
   */
  public async updateTransaction(id: number, req: TransactionRequest, actor: User):
  Promise<Transaction | undefined> {
    const existing = await this.manager.findOne(Transaction, { where: { id }, relations: { from: true } });
    if (!existing) throw new NotFoundError(`Transaction ${id} does not exist.`);

    return runInTransactionWithLockedUsers(this.manager, [existing.from.id, req.from], async (manager) => {
      const service = new TransactionService(manager);
      const previous = await service.getSingleTransaction(id);
      if (!previous) throw new NotFoundError(`Transaction ${id} does not exist.`);
      const previousFields = await service.auditedFields(previous);

      const updated = await service.replaceTransaction(id, req);
      if (updated) {
        await new AuditService(manager).log(actor, {
          action: AuditAction.TRANSACTION_UPDATE,
          entityType: AuditEntityType.TRANSACTION,
          entityId: id,
          changes: AuditService.diff(previousFields, await service.auditedFields(updated)),
        });
      }
      return updated;
    });
  }

  private async replaceTransaction(id: number, req: TransactionRequest): Promise<Transaction | undefined> {
    if (await this.isPaidByTerminal(id)) {
      throw new TerminalPaidTransactionError(id);
    }

    const existing = await this.getSingleTransaction(id);
    if (!existing) return undefined;
    TransactionService.assertNotInvoiced(existing);

    // The point of sale revision also pins every container revision, which
    // verification checks against it.
    if (req.createdBy !== existing.createdBy.id
      || req.pointOfSale?.id !== existing.pointOfSale.pointOfSale.id
      || req.pointOfSale?.revision !== existing.pointOfSale.revision) {
      return undefined;
    }

    const verification = await this.verifyTransaction(req, true);
    if (!verification.valid || !verification.context) {
      return undefined;
    }
    const { context } = verification;

    const buyer = context.users.get(req.from)!;
    const buyerChanged = buyer.id !== existing.from.id;
    if (buyerChanged && buyer.deleted) {
      return undefined;
    }

    const oldCost = existing.subTransactions
      .flatMap((sub) => sub.subTransactionRows)
      .reduce((total, row) => total.add(row.product.priceInclVat.multiply(row.amount)), dinero({ amount: 0 }));

    // Removing the old rows first lets the balance check below see the balance without them.
    await this.manager.delete(SubTransaction, { transaction: { id } });
    await this.invalidateBalanceCache(existing);

    if (!buyer.canGoIntoDebt && (buyerChanged || context.totalCost!.greaterThan(oldCost))
      && !(await this.verifyBalance(req, context.totalCost))) {
      throw new InsufficientBalanceError(buyer.id);
    }

    const transaction = Object.assign(await this.asTransaction(req, context), { id });
    await this.manager.save(Transaction, transaction);

    const updatedTransaction = await this.getSingleTransaction(id);
    if (updatedTransaction) {
      await this.invalidateBalanceCache(updatedTransaction);
    }

    await new DebtorService(this.manager).clearSettledFines([
      ...TransactionService.involvedUserIds(existing),
      ...(updatedTransaction ? TransactionService.involvedUserIds(updatedTransaction) : []),
    ]);

    return updatedTransaction;
  }

  /**
   * Deletes a transaction, together with the audit entry for it.
   * @param {number} id - the id of the requested transaction
   * @param actor - the user deleting the transaction, recorded in the audit log
   * @returns the deleted transaction
   * @throws {NotFoundError} when the transaction does not exist
   * @throws {TerminalPaidTransactionError} when the transaction was paid by card terminal
   * @throws {InvoicedTransactionError} when any of its rows is on an invoice
   */
  public async deleteTransaction(id: number, actor: User): Promise<Transaction> {
    return runInTransaction(this.manager, async (manager) => {
      const service = new TransactionService(manager);
      if (await service.isPaidByTerminal(id)) {
        throw new TerminalPaidTransactionError(id);
      }

      const transaction = await service.getSingleTransaction(id);
      if (!transaction) throw new NotFoundError(`Transaction ${id} does not exist.`);
      TransactionService.assertNotInvoiced(transaction);
      // A deleted transaction leaves nothing to look up later, so keep what it was on the entry itself.
      const fields = await service.auditedFields(transaction);
      await manager.delete(Transaction, id);
      await service.invalidateBalanceCache(transaction);
      await new DebtorService(manager).clearSettledFines(TransactionService.involvedUserIds(transaction));
      await new AuditService(manager).log(actor, {
        action: AuditAction.TRANSACTION_DELETE,
        entityType: AuditEntityType.TRANSACTION,
        entityId: id,
        changes: fields,
      });
      return transaction;
    });
  }

  /**
   * Returns the distinct set of users that the given user has most recently charged
   * via an authenticated point of sale (useAuthentication = true), ordered by the
   * most recent transaction timestamp descending.
   * @param createdById - The user whose cashier history to query
   * @param take - Maximum number of users to return
   */
  public async getRecentlyChargedUsers(createdById: number, take = 50): Promise<User[]> {
    take = Math.min(Math.max(1, Math.trunc(take)), maxPagination());
    const rows = await this.manager
      .createQueryBuilder(Transaction, 't')
      .select('t.fromId', 'fromId')
      .innerJoin('t.pointOfSale', 'pos')
      .where('t.createdById = :createdById', { createdById })
      .andWhere('pos.useAuthentication = :auth', { auth: true })
      .groupBy('t.fromId')
      .orderBy('MAX(t.createdAt)', 'DESC')
      .limit(take)
      .getRawMany<{ fromId: number }>();

    if (rows.length === 0) return [];

    const ids = rows.map((r) => Number(r.fromId));
    const [users] = await new UserService(this.manager).getUsers({ id: ids });

    const order = new Map(ids.map((id, i) => [id, i]));
    return users.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }
}
