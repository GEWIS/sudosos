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
 * This is the module page of the user-service.
 *
 * @module users
 */

import { PaginationParameters } from '../helpers/pagination';
import { AuthenticatorStatusResponse, BaseUserResponse, UserResponse } from '../controller/response/user-response';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import User, { LocalUserTypes, TermsOfServiceStatus, TOSRequired, UserType } from '../entity/user/user';
import TermsOfServiceAcceptance from '../entity/user/terms-of-service-acceptance';
import TermsOfServiceService from './terms-of-service-service';
import OrganMembership from '../entity/organ/organ-membership';
import { CreateUserRequest, UpdateUserRequest } from '../controller/request/user-request';
import TransactionService, { TransactionFilterParameters, TransactionWithValue } from './transaction-service';
import TransferService, { TransferFilterParameters } from './transfer-service';
import Transfer, { TransferCategory } from '../entity/transactions/transfer';
import Transaction from '../entity/transactions/transaction';
import {
  encodeFinancialMutationCursor,
  FinancialMutationCursor,
  financialMutationCursorExists,
  FinancialMutationType,
} from '../helpers/financial-mutation-cursor';
import { AcceptTosRequest } from '../controller/request/accept-tos-request';
import AuthenticationService, { ResetTokenInfo } from './authentication-service';
import BalanceService from './balance-service';
import AssignedRole from '../entity/rbac/assigned-role';
import { NotificationTypes } from '../notifications/notification-types';
import Notifier, { WelcomeToSudososOptions, WelcomeWithResetOptions } from '../notifications';
import {
  Brackets, FindManyOptions, FindOptionsRelations, FindOptionsWhere, In, Not, QueryFailedError, Raw,
} from 'typeorm';
import PointOfSaleService from './point-of-sale-service';
import { UserTypeUpdatedOptions, UserTypeUpdatedWithResetOptions } from '../notifications/notification-options';
import LocalAuthenticator from '../entity/authenticator/local-authenticator';
import PinAuthenticator from '../entity/authenticator/pin-authenticator';
import NfcAuthenticator from '../entity/authenticator/nfc-authenticator';
import KeyAuthenticator from '../entity/authenticator/key-authenticator';
import LDAPAuthenticator from '../entity/authenticator/ldap-authenticator';
import WrappedService from './wrapped-service';
import StripeService from './stripe-service';
import PayoutRequestService from './payout-request-service';
import Config from '../config';
import WithManager, { runInTransaction } from '../database/with-manager';
import { ConflictError, NotFoundError, OpenDepositsError, UnknownFinancialMutationCursorError } from '../errors';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';
import AuditService, { AuditActor, AuditFieldChange } from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { afterCommit } from '../subscriber/after-commit-subscriber';

/**
 * Parameters used to filter on Get Users functions.
 */
export interface UserFilterParameters {
  search?: string,
  active?: boolean,
  ofAge?: boolean,
  id?: number | number[],
  deleted?: boolean,
  allowDeleted?: boolean,
  type?: UserType | UserType[],
  /** Matched case-insensitively, ignoring surrounding whitespace. */
  email?: string,
  organId?: number,
  assignedRoleIds?: number | number[],
  pointOfSaleId?: number,
  allowPos?: boolean,
}

/**
 * Kind of financial mutation to filter the combined history on:
 * `transaction` for purchases, `transfer` for every transfer,
 * or a single {@link TransferCategory}.
 */
export type FinancialMutationKind = 'transaction' | 'transfer' | TransferCategory;

export const FINANCIAL_MUTATION_KINDS: readonly FinancialMutationKind[] = [
  'transaction', 'transfer', ...Object.values(TransferCategory),
];

export type FinancialMutationsFilterParams = TransactionFilterParameters & TransferFilterParameters & {
  kind?: FinancialMutationKind[],
};

/** An entry of a user's combined history: a purchase or a transfer. */
export type FinancialMutation = TransactionWithValue | Transfer;

export enum AcceptTosResult {
  SUCCESS = 'SUCCESS',
  USER_NOT_FOUND = 'USER_NOT_FOUND',
  NOT_CURRENT_VERSION = 'NOT_CURRENT_VERSION',
  ALREADY_ACCEPTED = 'ALREADY_ACCEPTED',
}

export default class UserService extends WithManager {

  /**
   * Parses a User entity to a BaseUserResponse
   * @param user - User to parse
   * @param timestamps - Boolean if createdAt and UpdatedAt should be included
   */
  public static asBaseUserResponse(user: User, timestamps: boolean): BaseUserResponse {
    if (!user) return undefined;
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      nickname: user.nickname,
      createdAt: timestamps ? user.createdAt.toISOString() : undefined,
      updatedAt: timestamps ? user.updatedAt.toISOString() : undefined,
      pos: user.pointOfSale ? PointOfSaleService.asBasePointOfSaleInfoResponse(user.pointOfSale) : undefined,
    } as BaseUserResponse;
  }

  /**
   * Parses a User entity to a UserResponse
   * @param user - User entity with loaded relations (especially memberUser)
   * @param timestamps - Whether to include createdAt and updatedAt
   * @param acceptedToS - The user's computed TOS status. When omitted, acceptedToS
   * is left undefined; for a list of users, look the statuses up with
   * TermsOfServiceService.getUsersTosStatus.
   */
  public static asUserResponse(
    user: User, timestamps = false, acceptedToS?: TermsOfServiceStatus,
  ): UserResponse {
    if (!user) return undefined;

    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      nickname: user.nickname,
      createdAt: timestamps ? user.createdAt.toISOString() : undefined,
      updatedAt: timestamps ? user.updatedAt.toISOString() : undefined,
      active: user.active,
      deleted: user.deleted,
      type: UserType[user.type],
      email: user.email,
      tosRequired: user.tosRequired,
      acceptedToS,
      extensiveDataProcessing: user.extensiveDataProcessing,
      ofAge: user.ofAge,
      canGoIntoDebt: user.canGoIntoDebt,
      memberId: user.memberUser?.memberId,
      pos: user.pointOfSale ? PointOfSaleService.asBasePointOfSaleInfoResponse(user.pointOfSale) : undefined,
      expiryDate: user.expiryDate ? user.expiryDate.toISOString() : null,
      productSelfService: user.productSelfService,
    };
  }

  private static getUserRelations(options: { pos?: boolean } = {}): FindOptionsRelations<User> {
    const { pos = false } = options;
    const relations: FindOptionsRelations<User> = {
      memberUser: true,
    };
    if (pos) {
      relations.pointOfSale = true;
    }
    return relations;
  }

  /**
   * Returns FindOptionsRelations for loading user with nested relations
   * When base is empty string, returns direct User relations
   * When base is provided (default: 'user'), wraps user relations in that relation name
   * @param options - Options object
   * @param options.base - Base relation name (default: 'user', empty string for direct User relations)
   * @param options.pos - Whether to include pointOfSale relation (default: false)
   * @returns FindOptionsRelations for the specified entity type
   */
  public static getRelations<T = any>(options: { base?: string; pos?: boolean } = {}): FindOptionsRelations<T> {
    const { base = 'user', pos = false } = options;
    const userRelations = this.getUserRelations({ pos });

    // If base is empty, return direct User relations
    if (base === '') {
      return userRelations as FindOptionsRelations<T>;
    }

    // Otherwise, wrap in the base relation
    return {
      [base]: userRelations,
    } as FindOptionsRelations<T>;
  }

  /**
   * Returns FindManyOptions based on the given filter parameters
   * Note: search parameter is handled separately in getUsers() via query builder
   * @param params - The filter params to apply
   */
  public static getOptions(params: UserFilterParameters = {}): FindManyOptions<User> {
    const filterMapping: FilterMapping = {
      active: 'active',
      ofAge: 'ofAge',
      id: 'id',
      deleted: 'deleted',
    };

    const relations: FindOptionsRelations<User> = UserService.getUserRelations({ pos: true });

    // Build where clause, but handle id, type and email separately
    const { id, type, email, ...otherParams } = params;
    const baseWhere = QueryFilter.createFilterWhereClause(filterMapping, otherParams);

    // Handle id array properly with In() operator
    let idFilter: any;
    if (id !== undefined) {
      if (Array.isArray(id)) {
        idFilter = In(id);
      } else {
        idFilter = id;
      }
    }

    const where: FindOptionsWhere<User> = {
      ...baseWhere,
      ...(idFilter !== undefined ? { id: idFilter } : {}),
    };
    if (type !== undefined) where.type = Array.isArray(type) ? In(type) : type;
    if (email !== undefined) {
      where.email = Raw((alias) => `LOWER(${alias}) = :email`, { email: email.trim().toLowerCase() });
    }

    // Handle deleted filter
    if (params.allowDeleted) {
      // Allow both deleted and non-deleted users
      delete where.deleted;
    } else if (params.deleted === undefined) {
      where.deleted = false;
    }

    // Handle pointOfSaleId filter
    if (params.pointOfSaleId !== undefined) {
      where.pointOfSale = { id: params.pointOfSaleId };
      // When filtering by pointOfSaleId, we need to allow POINT_OF_SALE type users
    } else if (!params.type && !params.allowPos) {
      // Exclude POINT_OF_SALE type unless type filter is explicitly set or allowPos is true
      where.type = Not(UserType.POINT_OF_SALE);
    }

    const options: FindManyOptions<User> = {
      where,
      order: { id: 'DESC' },
    };

    return { ...options, relations };
  }

  /**
   * Function for getting all Users
   * @param filters - Query filters to apply
   * @param pagination - Pagination to adhere to
   */
  public async getUsers(
    filters: UserFilterParameters = {}, pagination: PaginationParameters = {},
  ): Promise<[User[], number]> {
    const { take, skip } = pagination;

    // Pre-process organId and assignedRoleIds to get user IDs
    const processedFilters = { ...filters };
    if (filters.organId) {
      // This allows us to search for organ members
      const userIds = await OrganMembership
        .find({ where: { organ: { id: filters.organId } }, relations: {
          user: true,
        } });
      processedFilters.id = userIds.map((auth) => auth.user.id);
    }
    if (filters.assignedRoleIds) {
      // Get all user IDs of the user belonging to any of the given roles
      const assignedRoles = await AssignedRole
        .find({ where: { roleId: In(filters.assignedRoleIds as number[]) } });
      const userIds = assignedRoles.map((r) => r.userId);
      if (processedFilters.id && Array.isArray(processedFilters.id)) {
        // If we already have a list of IDs to filter on, we need to filter on the intersection
        processedFilters.id = processedFilters.id.filter((id) => userIds.includes(id));
      } else if (processedFilters.id) {
        // If we only have a single ID to filter on, only keep it if it exists in one of the roles
        processedFilters.id = userIds.includes(processedFilters.id as number) ? processedFilters.id : [-1];
      } else {
        // No existing filter on user ID, so we set the filter to the list of users in these groups
        processedFilters.id = userIds;
      }
    }

    // Handle search by getting matching user IDs first
    let searchUserIds: number[] | undefined;
    if (processedFilters.search) {
      const escapeLikeWildcard = (value: string) => value.replace(/[%_]/g, '\\$&');
      const searchTerms = processedFilters.search.split(' ').slice(0, 2).map(term => `%${escapeLikeWildcard(term)}%`);
      const fullNameSearch = `%${escapeLikeWildcard(processedFilters.search)}%`;
      const memberIdMatch = processedFilters.search.trim().match(/^m?(\d+)$/i);
      const memberIdTerm = memberIdMatch ? `${memberIdMatch[1]}%` : undefined;

      const searchBuilder = this.manager.createQueryBuilder(User, 'user')
        .leftJoin('user.memberUser', 'memberUser')
        .select('user.id', 'id')
        .where('user.type != :posType', { posType: UserType.POINT_OF_SALE });

      // Only filter by deleted if allowDeleted is not true
      if (!processedFilters.allowDeleted) {
        searchBuilder.andWhere('user.deleted = :deleted', { deleted: processedFilters.deleted ?? false });
      }

      searchBuilder.andWhere(new Brackets(qb => {
        qb.where('CONCAT(user.firstName, \' \', COALESCE(user.nickname, \'\'), \' \', user.lastName) LIKE :name')
          .orWhere('CONCAT(user.firstName, \' \', user.lastName) LIKE :name');

        searchTerms.forEach((term, index) => {
          qb.orWhere(`user.firstName LIKE :term${index}`)
            .orWhere(`user.nickname LIKE :term${index}`)
            .orWhere(`user.lastName LIKE :term${index}`)
            .orWhere(`user.email LIKE :term${index}`);
        });

        if (memberIdTerm) {
          qb.orWhere('CAST(memberUser.memberId AS CHAR) LIKE :memberIdTerm');
        }
      }), {
        name: fullNameSearch,
        ...Object.fromEntries(searchTerms.map((term, index) => [`term${index}`, term])),
        ...(memberIdTerm ? { memberIdTerm } : {}),
      });

      const searchResults = await searchBuilder.getRawMany();
      searchUserIds = searchResults.map((r) => r.id);

      // Combine with existing id filter
      if (processedFilters.id) {
        const existingIds = Array.isArray(processedFilters.id) ? processedFilters.id : [processedFilters.id];
        processedFilters.id = existingIds.filter((id) => searchUserIds.includes(id));
        // If intersection is empty, no users will match
        if (processedFilters.id.length === 0) {
          processedFilters.id = [-1]; // Use invalid ID to ensure no results
        }
      } else {
        processedFilters.id = searchUserIds.length > 0 ? searchUserIds : [-1]; // Use invalid ID if no search results
      }

      // Remove search from filters as it's now handled via id filter
      delete processedFilters.search;
    }

    const users = await this.manager.find(User, { ...UserService.getOptions(processedFilters), take, skip });
    const count = await this.manager.count(User, UserService.getOptions(processedFilters));

    return [users, count];
  }

  /**
   * Function for getting a single user based on ID
   * @param id - ID of the user to return
   * @param options - Lookup options
   * @param options.allowDeleted - Whether to include soft-deleted users (default: false)
   * @param options.allowPos - Whether to include point of sale users (default: false)
   * @returns User if exists
   * @returns undefined if user does not exist
   */
  public async getSingleUser(
    id: number,
    options: { allowDeleted?: boolean, allowPos?: boolean } = {},
  ): Promise<User | undefined> {
    const { allowDeleted = false, allowPos = false } = options;
    const user = await this.manager.findOne(User, UserService.getOptions({ id, allowDeleted, allowPos }));
    if (!user) {
      return undefined;
    }
    return user;
  }

  /**
   * Returns the user behind a point of sale, including its point of sale relation.
   * @param pointOfSaleId - The point of sale to look up.
   */
  public async getSingleUserByPointOfSaleId(pointOfSaleId: number): Promise<User | undefined> {
    return this.manager.findOne(User, UserService.getOptions({ pointOfSaleId }));
  }

  /**
   * Returns whether a user with the given ID exists.
   * @param id - The user ID to check.
   * @param options - Lookup options, as in {@link getSingleUser}.
   */
  public async userExists(
    id: number, options: { allowDeleted?: boolean, allowPos?: boolean } = {},
  ): Promise<boolean> {
    return this.manager.exists(User, UserService.getOptions({ id, ...options }));
  }

  /**
   * Returns a user with their current fine group and fines loaded.
   * @param id - The user to return.
   */
  public async getUserWithFines(id: number): Promise<User | undefined> {
    return this.manager.findOne(User, {
      ...UserService.getOptions({ id, allowDeleted: true }),
      relations: { currentFines: { fines: true } },
    });
  }

  /**
   * Returns the IDs from the given list that belong to an existing user.
   * @param ids - The candidate user IDs.
   */
  public async getExistingUserIds(ids: number[]): Promise<number[]> {
    if (ids.length === 0) return [];
    const users = await this.manager.find(User, UserService.getOptions({ id: ids }));
    return users.map((user) => user.id);
  }

  /**
   * Returns whether another non-deleted local account already uses the given email
   * (compared case-insensitively).
   * @param email - Email address to check
   * @param excludeUserId - Optional user ID to ignore (for self-updates)
   */
  public async isLocalEmailTaken(email: string, excludeUserId?: number): Promise<boolean> {
    const normalized = email?.trim().toLowerCase();
    if (!normalized) return false;
    const qb = this.manager.createQueryBuilder(User, 'user')
      .select('user.id')
      .where('LOWER(user.email) = :email', { email: normalized })
      .andWhere('user.deleted = :deleted', { deleted: false })
      .andWhere('user.type IN (:...types)', { types: LocalUserTypes });
    if (excludeUserId !== undefined) {
      qb.andWhere('user.id != :excludeUserId', { excludeUserId });
    }
    return (await qb.getOne()) !== null;
  }

  /**
   * Function for creating a user
   * @param createUserRequest - The user to create
   * @param actor - The user creating the account, recorded in the audit log.
   * @returns The created user
   */
  public async createUser(createUserRequest: CreateUserRequest, actor: User): Promise<User | undefined> {
    // Check if user needs to accept TOS.
    const tosRequired = TOSRequired.includes(createUserRequest.type);

    let expiryDate: Date | undefined;
    if (LocalUserTypes.includes(createUserRequest.type)) {
      expiryDate = new Date();
      expiryDate.setMonth(expiryDate.getMonth() + 18);
    }

    const { user, resetTokenInfo } = await runInTransaction(this.manager, async (manager) => {
      const saved = await manager.save(User, {
        ...createUserRequest,
        lastName: createUserRequest.lastName || '',
        tosRequired,
        expiryDate,
      } as User);

      let token: ResetTokenInfo | undefined;
      if (LocalUserTypes.includes(saved.type)) {
        token = await new AuthenticationService(manager).createResetToken(saved);
      }

      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_CREATE,
        entityType: AuditEntityType.USER,
        entityId: saved.id,
        changes: { type: UserType[saved.type] },
      });
      return { user: saved, resetTokenInfo: token };
    });

    // Local users will receive a reset link.
    if (resetTokenInfo) {
      await afterCommit(this.manager, () => Notifier.getInstance().notify({
        type: NotificationTypes.WelcomeWithReset,
        userId: user.id,
        params: new WelcomeWithResetOptions(
          user.email,
          resetTokenInfo,
        ),
      }));
    } else {
      await afterCommit(this.manager, () => Notifier.getInstance().notify({
        type: NotificationTypes.WelcomeToSudosos,
        userId: user.id,
        params: new WelcomeToSudososOptions(),
      }));
    }
    return Promise.resolve(this.getSingleUser(user.id));
  }

  /**
   * Which authentication methods are configured for a user. Only says whether each
   * method exists, never its secret.
   */
  public async getAuthenticatorStatus(userId: number): Promise<AuthenticatorStatusResponse> {
    const [pin, nfc, local, key, ldap] = await Promise.all([
      this.manager.exists(PinAuthenticator, { where: { userId } }),
      this.manager.exists(NfcAuthenticator, { where: { userId } }),
      this.manager.exists(LocalAuthenticator, { where: { userId } }),
      this.manager.exists(KeyAuthenticator, { where: { userId } }),
      this.manager.exists(LDAPAuthenticator, { where: { userId } }),
    ]);
    return { pin, nfc, local, key, ldap };
  }

  /**
   * Resolve open Stripe deposits to the user before deleting them: unpaid ones are cancelled
   * at Stripe, so they cannot credit the deleted account later.
   *
   * This talks to Stripe, so call it before opening the transaction that closes the user, then
   * pass the returned IDs to {@link closeUser}.
   * @param userId - The ID of the user that is about to be deleted.
   * @throws OpenDepositsError if a deposit to the user is processing or paid.
   * @returns The IDs of the open deposits that can no longer credit the user.
   */
  public async resolveOpenDeposits(userId: number): Promise<number[]> {
    const openDeposits = await StripeService.getOpenStripeDeposits(userId, this.manager);
    // Only reach Stripe when needed: servers without Stripe settings can still delete users.
    if (openDeposits.length === 0) return [];
    const payable = await new StripeService(this.manager).cancelOpenStripeDeposits(openDeposits);
    if (payable.length > 0) throw new OpenDepositsError(payable.map((d) => d.id));
    return openDeposits.map((d) => d.id);
  }

  /**
   * Delete a user whose balance is zero: close the account and remove its NFC
   * authenticator. Open Stripe deposits are resolved first, then the user is locked
   * for the rest of the work.
   * @param userId - The user to delete.
   * @param actor - The user deleting the account, recorded in the audit log.
   * @throws NotFoundError when the user does not exist or is already deleted.
   * @throws ConflictError when the user's balance is not zero.
   * @throws OpenDepositsError when a deposit to the user is processing or paid.
   */
  public async deleteUser(userId: number, actor: User): Promise<void> {
    const user = await this.getSingleUser(userId);
    if (!user) throw new NotFoundError(`User ${userId} does not exist.`);

    const resolvedDepositIds = await this.resolveOpenDeposits(userId);
    await runInTransactionWithLockedUsers(this.manager, [userId], async (manager) => {
      const current = await manager.findOne(User, UserService.getOptions({ id: userId }));
      if (!current) throw new NotFoundError(`User ${userId} does not exist.`);

      await new UserService(manager).closeUser(userId, actor, true, resolvedDepositIds);
      await manager.delete(NfcAuthenticator, userId);
      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_DELETE,
        entityType: AuditEntityType.USER,
        entityId: userId,
        changes: { type: UserType[current.type] },
      });
    });
  }

  /**
   * Closes a user account by setting the user's status to deleted and inactive.
   * Also, it sets canGoIntoDebt to false.
   *
   * Deleting is refused while a deposit to the user may still credit them. Resolve open deposits
   * with {@link resolveOpenDeposits} first, outside any transaction, and pass the IDs it returns;
   * any other open deposit, such as one started since, blocks deletion. This method itself does
   * not talk to Stripe, so it can run inside the caller's transaction. In that transaction the
   * user row is locked, so no deposit can start for the user until it commits.
   *
   * Deleting also cancels the payout requests of the user that are still open, so none can be
   * approved for the closed account.
   *
   * @param userId - The ID of the user to close the account for.
   * @param actor - Who closes the account, recorded on the payout requests it cancels. The caller
   * records the closing itself in the audit log.
   * @param deleted - Whether the user is being deleted or not.
   * @param resolvedDepositIds - Open deposits that {@link resolveOpenDeposits} resolved.
   * @throws {ConflictError} if the user has a non-zero balance and is being deleted.
   * @throws OpenDepositsError if the user is being deleted while a deposit to them is still open.
   * @returns A promise that resolves when the user account has been closed.
   */
  public async closeUser(
    userId: number, actor: AuditActor, deleted = false, resolvedDepositIds: number[] = [],
  ): Promise<User | undefined> {
    const { manager } = this;
    if (deleted && manager.queryRunner?.isTransactionActive && !Config.get().database.isSqlite) {
      // Deposit starts lock the same row, so none can begin between the check below and commit.
      await manager.createQueryBuilder(User, 'u').setLock('pessimistic_write')
        .where('u.id = :id', { id: userId }).getOne();
    }

    const user = await manager.findOne(User, UserService.getOptions({ id: userId, allowDeleted: true }));
    if (!user) return undefined;

    if (deleted) {
      const balance = await new BalanceService(manager).getBalance(userId);
      const isZero = balance.amount.amount === 0;
      if (!isZero) {
        throw new ConflictError('Cannot delete user with non-zero balance.');
      }

      const unresolved = (await StripeService.getOpenStripeDeposits(userId, manager))
        .filter((d) => !resolvedDepositIds.includes(d.id));
      if (unresolved.length > 0) throw new OpenDepositsError(unresolved.map((d) => d.id));

      await new PayoutRequestService(manager).cancelOpenPayoutRequests(userId, actor);
    }

    user.deleted = deleted;
    user.active = false;
    user.canGoIntoDebt = false;

    await manager.save(user);
    return user;
  }

  /**
   * The changes of a user to record in the audit log. Names and email addresses are only marked
   * as changed: audit entries are never deleted, so personal data in them could not be erased.
   * @param before - The account fields before the change.
   * @param after - The account fields after the change.
   * @returns the changed fields, or undefined when nothing changed.
   */
  public static diffForAudit(
    before: Record<string, unknown>, after: Record<string, unknown>,
  ): Record<string, AuditFieldChange | { changed: true }> | undefined {
    const changes: Record<string, AuditFieldChange | { changed: true }> | undefined = AuditService.diff(before, after);
    if (!changes) return undefined;
    for (const field of ['firstName', 'lastName', 'nickname', 'email']) {
      if (changes[field]) changes[field] = { changed: true };
    }
    return changes;
  }

  /**
   * Apply the supplied account fields, including Wrapped cleanup on consent withdrawal.
   * @param userId - The user to update.
   * @param changes - The fields to update.
   * @param actor - The user making the change, recorded in the audit log.
   */
  public async patchUser(
    userId: number,
    changes: Partial<Pick<User, keyof UpdateUserRequest | 'expiryNotificationSent'>>,
    actor: User,
  ): Promise<void> {
    if (Object.keys(changes).length === 0) return;
    await runInTransactionWithLockedUsers(this.manager, [userId], async (manager) => {
      const user = await manager.findOne(User, UserService.getOptions({
        id: userId, allowDeleted: true, allowPos: true,
      }));

      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      if (user) {
        for (const [key, value] of Object.entries(changes)) {
          if (value === undefined) continue;
          before[key] = (user as unknown as Record<string, unknown>)[key];
          after[key] = value;
        }
      }

      await manager.update(User, userId, changes);
      if (changes.extensiveDataProcessing === false) {
        await new WrappedService(manager).deleteWrappedForUser(userId);
      }

      if (user) {
        const diff = UserService.diffForAudit(before, after);
        if (diff) {
          await new AuditService(manager).log(actor, {
            action: AuditAction.USER_UPDATE,
            entityType: AuditEntityType.USER,
            entityId: userId,
            changes: diff,
          });
        }
      }
    });
  }

  /**
   * Update a user and record the change.
   * @param userId - The user to update.
   * @param updateUserRequest - The fields to update.
   * @param actor - The user making the change, recorded in the audit log.
   */
  public async updateUser(userId: number, updateUserRequest: UpdateUserRequest, actor: User):
  Promise<User | undefined> {
    const user = await this.manager.findOne(User, UserService.getOptions({ id: userId, allowDeleted: true }));
    if (!user) return undefined;
    const { expiryDate, ...fields } = updateUserRequest;
    await this.patchUser(userId, {
      ...fields, expiryDate: typeof expiryDate === 'string' ? new Date(expiryDate) : expiryDate,
    }, actor);
    return (await this.manager.findOne(User, UserService.getOptions({ id: userId, allowDeleted: true }))) ?? undefined;
  }

  /**
   * Accept the ToS for the user with the given ID.
   * @param userId - ID of the user to accept the ToS for.
   * @param params - The accepted version, which must be the current one, and the consent to extensive data processing.
   * @returns The result of processing the request
   */
  public async acceptToS(userId: number, params: AcceptTosRequest): Promise<AcceptTosResult> {
    const currentVersion = await TermsOfServiceService.getCurrentVersion();
    if (params.version !== currentVersion) return AcceptTosResult.NOT_CURRENT_VERSION;

    class AlreadyAcceptedError extends Error {}

    try {
      return await runInTransaction(this.manager, async (manager) => {
        const user = await manager.findOne(User, UserService.getOptions({ id: userId }));
        if (!user) return AcceptTosResult.USER_NOT_FOUND;

        const existing = await manager.findOne(TermsOfServiceAcceptance, {
          where: { userId, versionNumber: params.version },
        });
        if (existing) return AcceptTosResult.ALREADY_ACCEPTED;

        try {
          await manager.save(TermsOfServiceAcceptance, {
            userId,
            versionNumber: params.version,
          } as TermsOfServiceAcceptance);
        } catch (error) {
          if (error instanceof QueryFailedError) throw new AlreadyAcceptedError();
          throw error;
        }

        const withdrawsConsent = user.extensiveDataProcessing && !params.extensiveDataProcessing;
        await manager.update(User, userId, {
          extensiveDataProcessing: params.extensiveDataProcessing,
        });
        if (withdrawsConsent) {
          await new WrappedService(manager).deleteWrappedForUser(userId);
        }
        await new AuditService(manager).log(user, {
          action: AuditAction.USER_ACCEPT_TOS,
          entityType: AuditEntityType.USER,
          entityId: userId,
          changes: {
            version: params.version,
            extensiveDataProcessing: params.extensiveDataProcessing,
          },
        });
        return AcceptTosResult.SUCCESS;
      });
    } catch (error) {
      if (error instanceof AlreadyAcceptedError) return AcceptTosResult.ALREADY_ACCEPTED;
      throw error;
    }
  }

  /**
   * Combined query to return a users transfers and transactions from the database.
   * Both queries return rows in the order of the combined history, so a page lies within
   * the first `skip + take` rows of each.
   * @param user - The user of which to get.
   * @param filters - Filter parameters to adhere to
   * @param paginationParameters - Pagination Parameters to adhere to.
   * @param after - Only return mutations after this cursor. Unlike `skip`, this keeps deep
   * pages cheap, and inserted mutations do not shift the next page.
   * @throws {UnknownFinancialMutationCursorError} if the cursor's mutation does not exist
   */
  public async getUserFinancialMutations(
    user: User,
    filters: FinancialMutationsFilterParams = {},
    paginationParameters: PaginationParameters = {},
    after?: FinancialMutationCursor,
  ): Promise<{ records: FinancialMutation[], count: number, nextCursor: string | null }> {
    if (after && !(await financialMutationCursorExists(this.manager, after, user.id))) {
      throw new UnknownFinancialMutationCursorError();
    }

    const skip = paginationParameters.skip ?? 0;
    const take = paginationParameters.take ?? 0;
    // The extra row tells whether there is a next page.
    const pagination: PaginationParameters = { take: skip + take + 1, skip: 0 };

    const { kind, ...queryFilters } = filters;
    const includeTransactions = kind === undefined || kind.includes('transaction');
    const transferCategories = kind === undefined || kind.includes('transfer')
      ? undefined
      : kind.filter((k): k is TransferCategory => k !== 'transaction');
    const includeTransfers = transferCategories === undefined || transferCategories.length > 0;

    const [transactions, transactionCount]: [TransactionWithValue[], number] = includeTransactions
      ? await new TransactionService(this.manager).getTransactions(queryFilters, pagination, user, after)
      : [[], 0];
    const transferFilters = transferCategories === undefined
      ? queryFilters
      : { ...queryFilters, category: transferCategories };
    const [transfers, transferCount]: [Transfer[], number] = includeTransfers
      ? await new TransferService(this.manager).getTransfers(transferFilters, pagination, user, after)
      : [[], 0];

    const transactionsById = new Map(transactions.map((t) => [t.id, t]));
    const transfersById = new Map(transfers.map((t) => [t.id, t]));

    const order = await this.orderFinancialMutations(
      transactions.map((t) => t.id), transfers.map((t) => t.id),
    );
    const page = order.slice(skip, skip + take);
    const last = page[page.length - 1];

    return {
      records: page.map(({ type, id }) => (type === 'transaction' ? transactionsById.get(id) : transfersById.get(id))),
      count: transactionCount + transferCount,
      nextCursor: last && order.length > skip + take ? encodeFinancialMutationCursor(last) : null,
    };
  }

  /**
   * Sorts mutations in the order of the combined history. This happens in SQL because
   * `createdAt` keeps microseconds that a JavaScript Date drops: sorting in memory could
   * disagree with the cursor conditions and skip or repeat mutations.
   */
  private async orderFinancialMutations(
    transactionIds: number[], transferIds: number[],
  ): Promise<FinancialMutationCursor[]> {
    const asCursors = (type: FinancialMutationType, ids: number[]) => ids.map((id) => ({ type, id }));
    // Each query already returns its rows in history order.
    if (transferIds.length === 0) return asCursors('transaction', transactionIds);
    if (transactionIds.length === 0) return asCursors('transfer', transferIds);

    const { manager } = this;
    const { driver } = manager.connection;
    const select = (entity: typeof Transaction | typeof Transfer, rank: number, ids: number[]) => {
      const table = driver.escape(manager.connection.getMetadata(entity).tableName);
      return `SELECT ${rank} AS mutationRank, ${driver.escape('id')} AS id, ${driver.escape('createdAt')} AS createdAt
        FROM ${table} WHERE ${driver.escape('id')} IN (${ids.map(() => '?').join(', ')})`;
    };
    const rows: { mutationRank: number | string, id: number | string }[] = await manager.query(`
      SELECT mutationRank, id FROM (
        ${select(Transaction, 0, transactionIds)}
        UNION ALL
        ${select(Transfer, 1, transferIds)}
      ) AS merged
      ORDER BY merged.createdAt DESC, merged.mutationRank DESC, merged.id DESC
    `, [...transactionIds, ...transferIds]);

    return rows.map((r) => ({
      type: Number(r.mutationRank) === 1 ? 'transfer' : 'transaction',
      id: Number(r.id),
    }));
  }

  /**
   * Function that checks if the users are both members of at least one organ that is not deleted.
   * @param left - User to check
   * @param right - User to check
   */
  public async areInSameOrgan(left: number, right: number) {
    const organIds = async (userId: number) => (await this.manager.find(OrganMembership, {
      where: { userId, organ: { deleted: false, type: UserType.ORGAN } },
    })).map((m) => m.organId);

    const leftIds = await organIds(left);
    const rightIds = await organIds(right);
    return rightIds.some((id) => leftIds.includes(id));
  }

  /**
   * Change a user's type and record it.
   * @param user - The user to change.
   * @param toType - The new user type.
   * @param actor - The user making the change, recorded in the audit log.
   */
  public async updateUserType(user: User, toType: UserType, actor: User) {
    const fromType = user.type;
    await runInTransaction(this.manager, async (manager) => {
      user.type = toType;
      if (toType === UserType.MEMBER) {
        user.expiryDate = null;
        user.expiryNotificationSent = false;
      }
      await manager.save(user);

      let removedLocalAuthenticator = false;
      if (toType === UserType.MEMBER) {
        // When an account is converted to a member account, remove local authenticator if it exists
        const localAuthenticator = await manager.findOne(LocalAuthenticator, { where: { user: { id: user.id } }, relations: {
          user: true,
        } });
        if (localAuthenticator) {
          await manager.remove(localAuthenticator);
          removedLocalAuthenticator = true;
        }
      }

      const audit = new AuditService(manager);
      await audit.log(actor, {
        action: AuditAction.USER_UPDATE_TYPE,
        entityType: AuditEntityType.USER,
        entityId: user.id,
        changes: {
          type: { before: UserType[fromType], after: UserType[toType] },
        },
      });
      if (removedLocalAuthenticator) {
        await audit.log(actor, {
          action: AuditAction.USER_DELETE_AUTHENTICATOR,
          entityType: AuditEntityType.USER,
          entityId: user.id,
          changes: { authenticator: 'local' },
        });
      }
    });

    switch (toType) {
      case UserType.LOCAL_USER:
        // When an account is converted to a local account, a password needs to be set.
        await afterCommit(this.manager, () => Notifier.getInstance().notify({
          type: NotificationTypes.UserTypeUpdatedWithReset,
          userId: user.id,
          params: new UserTypeUpdatedWithResetOptions(
            user.email,
            fromType,
            toType,
          ),
        }));
        return;
      case UserType.MEMBER:
        // Notify the user of the change made to their account
        await afterCommit(this.manager, () => Notifier.getInstance().notify({
          type: NotificationTypes.UserTypeUpdated,
          userId: user.id,
          params: new UserTypeUpdatedOptions(
            fromType,
            toType,
          ),
        }));
        return;
    }
  }
}
