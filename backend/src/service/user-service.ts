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

import { PaginationParameters } from '../helpers/pagination';
import { AuthenticatorStatusResponse, BaseUserResponse, UserResponse } from '../controller/response/user-response';
import QueryFilter from '../helpers/query-filter';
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
import ApiKeyService from './api-key-service';
import AuthenticationService, { ResetTokenInfo } from './authentication-service';
import BalanceService from './balance-service';
import ApiKey from '../entity/api-key';
import AssignedRole from '../entity/rbac/assigned-role';
import { NotificationTypes } from '../notifications/notification-types';
import Notifier, { ChangedEmailOptions, WelcomeToSudososOptions, WelcomeWithResetOptions } from '../notifications';
import {
  Brackets, EntityManager, FindManyOptions, FindOptionsRelations, FindOptionsWhere, In, Not, Raw,
} from 'typeorm';
import PointOfSaleService from './point-of-sale-service';
import { UserTypeUpdatedOptions, UserTypeUpdatedWithResetOptions } from '../notifications/notification-options';
import LocalAuthenticator from '../entity/authenticator/local-authenticator';
import ResetToken from '../entity/authenticator/reset-token';
import PinAuthenticator from '../entity/authenticator/pin-authenticator';
import NfcAuthenticator from '../entity/authenticator/nfc-authenticator';
import KeyAuthenticator from '../entity/authenticator/key-authenticator';
import LDAPAuthenticator from '../entity/authenticator/ldap-authenticator';
import WrappedService from './wrapped-service';
import QuickBuyService from './quick-buy-service';
import StripeService from './stripe-service';
import PaymentRequestService from './payment-request-service';
import PayoutRequestService from './payout-request-service';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import Config from '../config';
import WithManager, { runInTransaction } from '../database/with-manager';
import {
  ApiKeyAccountNameError, ConflictError, InvalidInputError, InvalidStateTransitionError, NotFoundError,
  OpenDepositsError, OpenPayoutRequestError, UnknownFinancialMutationCursorError,
} from '../errors';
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
      type: user.type,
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
   * Returns the relation tree for loading a user, wrapped in a base relation unless
   * `base` is empty.
   * @param options - Where to place the user relations and whether to include the point of sale.
   * @param options.base - Relation name to nest under (default: 'user', empty string for direct user relations)
   * @param options.pos - Whether to include pointOfSale relation (default: false)
   * @returns Relations for the requested entity type
   */
  public static getRelations<T = any>(options: { base?: string; pos?: boolean } = {}): FindOptionsRelations<T> {
    const { base = 'user', pos = false } = options;
    const userRelations = this.getUserRelations({ pos });

    if (base === '') {
      return userRelations as FindOptionsRelations<T>;
    }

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
    const { id, type, email, deleted = false, allowDeleted, pointOfSaleId, allowPos } = params;
    const where: FindOptionsWhere<User> = {
      ...QueryFilter.createFilterWhereClause({ active: 'active', ofAge: 'ofAge' }, params),
      ...(id !== undefined ? { id: Array.isArray(id) ? In(id) : id } : {}),
    };

    if (email !== undefined) {
      where.email = Raw((alias) => `LOWER(${alias}) = :email`, { email: email.trim().toLowerCase() });
    }
    if (!allowDeleted) where.deleted = deleted;
    if (pointOfSaleId !== undefined) where.pointOfSale = { id: pointOfSaleId };

    // A pointOfSaleId filter must include POINT_OF_SALE users; otherwise exclude them
    // unless a type filter or allowPos asks for them.
    if (type !== undefined) {
      where.type = Array.isArray(type) ? In(type) : type;
    } else if (pointOfSaleId === undefined && !allowPos) {
      where.type = Not(UserType.POINT_OF_SALE);
    }

    return { where, order: { id: 'DESC' }, relations: UserService.getUserRelations({ pos: true }) };
  }

  /**
   * Gets all users matching the filters.
   * @param filters - Query filters to apply
   * @param pagination - Pagination to adhere to
   */
  public async getUsers(
    filters: UserFilterParameters = {}, pagination: PaginationParameters = {},
  ): Promise<[User[], number]> {
    const { take, skip } = pagination;
    const { organId, assignedRoleIds, search } = filters;

    let { id } = filters;
    if (organId) {
      const memberships = await this.manager.find(OrganMembership, { where: { organId } });
      id = memberships.map((membership) => membership.userId);
    }
    if (assignedRoleIds) {
      const assignedRoles = await this.manager.find(AssignedRole, { where: { roleId: In([assignedRoleIds].flat()) } });
      id = UserService.intersectIds(id, assignedRoles.map((r) => r.userId));
    }
    if (search) id = UserService.intersectIds(id, await this.searchUserIds(search, filters));

    return this.manager.findAndCount(User, { ...UserService.getOptions({ ...filters, id }), take, skip });
  }

  /** The found IDs that the ID filter allows. Without a filter, all of them are allowed. */
  private static intersectIds(filter: number | number[] | undefined, found: number[]): number[] {
    if (filter === undefined) return found;
    const allowed = new Set([filter].flat());
    return found.filter((id) => allowed.has(id));
  }

  /**
   * Finds users by name, nickname, email address or member ID, except point of sale users.
   * @param search - The text to search for.
   * @param filters - Whether to find deleted users, as in {@link getOptions}.
   */
  private async searchUserIds(
    search: string, { deleted = false, allowDeleted }: Pick<UserFilterParameters, 'deleted' | 'allowDeleted'>,
  ): Promise<number[]> {
    const escapeLikeWildcard = (value: string) => value.replace(/[%_]/g, '\\$&');
    const searchTerms = search.split(' ').slice(0, 2).map((term) => `%${escapeLikeWildcard(term)}%`);
    const fullNameSearch = `%${escapeLikeWildcard(search)}%`;
    const memberIdMatch = search.trim().match(/^m?(\d+)$/i);
    const memberIdTerm = memberIdMatch ? `${memberIdMatch[1]}%` : undefined;

    const searchBuilder = this.manager.createQueryBuilder(User, 'user')
      .leftJoin('user.memberUser', 'memberUser')
      .select('user.id', 'id')
      .where('user.type != :posType', { posType: UserType.POINT_OF_SALE });

    if (!allowDeleted) searchBuilder.andWhere('user.deleted = :deleted', { deleted });

    searchBuilder.andWhere(new Brackets((qb) => {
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

    const users = await searchBuilder.getRawMany<{ id: number }>();
    return users.map((user) => user.id);
  }

  /**
   * Gets a single user based on ID.
   * @param id - ID of the user to return
   * @param options - Lookup options
   * @param options.allowDeleted - Whether to include soft-deleted users (default: false)
   * @param options.allowPos - Whether to include point of sale users (default: false)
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
   * Whether two email addresses reach the same account: sign-in ignores capitals and surrounding
   * spaces.
   */
  public static isSameEmail(a: string | undefined, b: string | undefined): boolean {
    return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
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
   * Creates a user.
   * @param createUserRequest - The user to create
   * @param actor - The user creating the account, recorded in the audit log.
   * @returns The created user
   */
  public async createUser(createUserRequest: CreateUserRequest, actor: User): Promise<User | undefined> {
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
   * Open Stripe payment intents of the user from deposits and payment-link attempts,
   * deduplicated by intent id.
   * @param userId - The user whose open intents to collect.
   * @param manager - Entity manager to use, e.g. the manager of a running transaction.
   */
  public static async collectOpenIntents(
    userId: number, manager: EntityManager,
  ): Promise<StripePaymentIntent[]> {
    const intents = new Map<number, StripePaymentIntent>();
    for (const deposit of await StripeService.getOpenStripeDeposits(userId, manager)) {
      intents.set(deposit.stripePaymentIntent.id, deposit.stripePaymentIntent);
    }
    for (const intent of await new PaymentRequestService(manager).getOpenPaymentIntentsOfUser(userId)) {
      intents.set(intent.id, intent);
    }
    return [...intents.values()];
  }

  /**
   * Resolve open Stripe deposits and payment-link intents of the user before deleting them or
   * creating their payout request: unpaid intents are cancelled at Stripe, so they cannot credit
   * the account later.
   *
   * This talks to Stripe, so call it before opening the transaction that changes the user, then
   * pass the returned IDs to {@link closeUser} or {@link assertNoOpenDeposits}.
   * @param userId - The ID of the user whose deposits to resolve.
   * @throws OpenDepositsError if a deposit or payment-link intent to the user is processing or paid.
   * @returns The IDs of the open payment intents that can no longer credit the user.
   */
  public async resolveOpenDeposits(userId: number): Promise<number[]> {
    const openIntents = await UserService.collectOpenIntents(userId, this.manager);
    // Only reach Stripe when needed: servers without Stripe settings can still delete users.
    if (openIntents.length === 0) return [];
    const payable = await new StripeService(this.manager).cancelOpenPaymentIntents(openIntents);
    if (payable.length > 0) throw new OpenDepositsError(payable.map((intent) => intent.id));
    return openIntents.map((intent) => intent.id);
  }

  /**
   * Check that no deposit or payment-link intent can still credit the user. Call it in a
   * transaction with the user locked, so that none can start before the commit.
   * @param userId - The user whose intents to check.
   * @param resolvedIntentIds - Open payment intents that {@link resolveOpenDeposits} resolved.
   * @throws OpenDepositsError if any other intent is open, such as one started since.
   */
  public async assertNoOpenDeposits(userId: number, resolvedIntentIds: number[]): Promise<void> {
    const unresolved = (await UserService.collectOpenIntents(userId, this.manager))
      .filter((intent) => !resolvedIntentIds.includes(intent.id));
    if (unresolved.length > 0) throw new OpenDepositsError(unresolved.map((intent) => intent.id));
  }

  /**
   * Delete a user whose balance is zero. Open Stripe deposits and payment-link intents are
   * resolved first, then the user is locked for the rest of the work.
   * @param userId - The user to delete.
   * @param actor - The user deleting the account, recorded in the audit log.
   * @throws NotFoundError when the user does not exist or is already deleted.
   * @throws ConflictError when the user's balance is not zero.
   * @throws OpenDepositsError when a deposit or payment-link intent to the user is processing or paid.
   */
  public async deleteUser(userId: number, actor: User): Promise<void> {
    const user = await this.getSingleUser(userId);
    if (!user) throw new NotFoundError(`User ${userId} does not exist.`);

    // Cancelling an open deposit or payment link at Stripe cannot be undone, so check the balance
    // first. The transaction checks it again with the user locked.
    const balance = await new BalanceService(this.manager).getBalance(userId);
    if (balance.amount.amount !== 0) {
      throw new ConflictError('Cannot delete user with non-zero balance.');
    }

    const resolvedIntentIds = await this.resolveOpenDeposits(userId);
    await runInTransactionWithLockedUsers(this.manager, [userId], async (manager) => {
      const current = await manager.findOne(User, UserService.getOptions({ id: userId }));
      if (!current) throw new NotFoundError(`User ${userId} does not exist.`);

      await new UserService(manager).closeUser(userId, actor, true, resolvedIntentIds);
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
   * Deleting is refused while a deposit or payment-link intent to the user may still credit them.
   * Resolve open intents with {@link resolveOpenDeposits} first, outside any transaction, and
   * pass the IDs it returns; any other open intent, such as one started since, blocks deletion.
   * This method itself does not talk to Stripe, so it can run inside the caller's transaction.
   * In that transaction the user row is locked, so no deposit or payment can start for the user
   * until it commits.
   *
   * Deleting also cancels the payout requests of the user that are still open, so none can be
   * approved for the closed account. It also removes the user's NFC card, so the card can be
   * linked to someone else, and revokes the API key of an integration.
   *
   * @param userId - The ID of the user to close the account for.
   * @param actor - Who closes the account, recorded on the payout requests it cancels and the API key
   * it revokes. The caller records the closing itself in the audit log.
   * @param deleted - Whether the user is being deleted or not.
   * @param resolvedIntentIds - Open payment intents that {@link resolveOpenDeposits} resolved.
   * @throws ConflictError if the user has a non-zero balance and is being deleted.
   * @throws OpenDepositsError if the user is being deleted while a deposit or payment-link intent
   * to them is still open.
   * @returns The updated user, or undefined if the user does not exist.
   */
  public async closeUser(
    userId: number, actor: AuditActor, deleted = false, resolvedIntentIds: number[] = [],
  ): Promise<User | undefined> {
    const { manager } = this;
    if (deleted && manager.queryRunner?.isTransactionActive && !Config.get().database.isSqlite) {
      // Deposit and payment-link starts lock the same row, so none can begin between the check below and commit.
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

      await this.assertNoOpenDeposits(userId, resolvedIntentIds);
      await new PayoutRequestService(manager).cancelOpenPayoutRequests(userId, actor);
      await manager.delete(NfcAuthenticator, userId);
      await new ApiKeyService(manager).deleteKeyOfClosedUser(userId, actor);
      await new QuickBuyService(manager).deleteSpotsOfUser(userId);
    }

    user.deleted = deleted;
    user.active = false;
    user.canGoIntoDebt = false;

    await manager.save(user);
    return user;
  }

  /**
   * Reopen a closed account as inactive and cancel its old payment links. What comes back and what
   * does not is described under "Reopening an account" in {@link users}.
   * @param userId - The user to reopen.
   * @param actor - The user reopening the account, recorded in the audit log.
   * @returns The reopened user.
   * @throws NotFoundError when the user does not exist.
   * @throws InvalidInputError when the user belongs to a point of sale, which closes together with it.
   * @throws InvalidStateTransitionError when the account is not closed.
   * @throws ConflictError when another local account took the email address in the meantime.
   */
  public async reopenUser(userId: number, actor: User): Promise<User> {
    return runInTransactionWithLockedUsers(this.manager, [userId], async (manager) => {
      const user = await manager.findOne(User, UserService.getOptions({
        id: userId, allowDeleted: true, allowPos: true,
      }));
      if (!user) throw new NotFoundError(`User ${userId} does not exist.`);
      if (user.type === UserType.POINT_OF_SALE) {
        throw new InvalidInputError('Cannot reopen the account of a point of sale.');
      }
      if (!user.deleted) throw new InvalidStateTransitionError(`User ${userId} is not deleted.`);
      // Local accounts sign in with their email address, so two open ones cannot share it.
      if (LocalUserTypes.includes(user.type) && await new UserService(manager).isLocalEmailTaken(user.email, userId)) {
        throw new ConflictError('Email address is already in use by another local account.');
      }

      await new PaymentRequestService(manager).cancelRequestsOfClosedUser(userId, actor);
      user.deleted = false;
      user.active = false;
      user.canGoIntoDebt = false;
      await manager.save(user);
      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_REOPEN,
        entityType: AuditEntityType.USER,
        entityId: userId,
        changes: { type: UserType[user.type] },
      });
      return user;
    });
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
   * Apply the supplied account fields, including the cleanup of Wrapped and the quick-buy spots on consent withdrawal. Nothing is
   * written when no field differs. A new email address of a local account cancels its password reset
   * links and is reported to the old address. A change of capitals alone is not a new address.
   * @param userId - The user to update.
   * @param changes - The fields to update.
   * @param actor - Who makes the change, recorded in the audit log.
   * @throws OpenPayoutRequestError when this would make the user active while a payout request of
   * theirs waits for a decision.
   * @throws ApiKeyAccountNameError when this would change the name of an account with an API key.
   */
  public async patchUser(
    userId: number,
    changes: Partial<Pick<
      User, Exclude<keyof UpdateUserRequest, 'currentPassword'> | 'expiryNotificationSent' | 'tosRequired'
    >>,
    actor: AuditActor,
  ): Promise<void> {
    if (Object.keys(changes).length === 0) return;
    await runInTransactionWithLockedUsers(this.manager, [userId], async (manager) => {
      const user = await manager.findOne(User, UserService.getOptions({
        id: userId, allowDeleted: true, allowPos: true,
      }));
      if (!user) return;

      if (changes.active && !user.active
        && await new PayoutRequestService(manager).hasOpenPayoutRequest(userId)) {
        throw new OpenPayoutRequestError(userId);
      }
      const renames = (['firstName', 'lastName', 'nickname'] as const)
        .some((field) => changes[field] !== undefined && changes[field] !== user[field]);
      if (renames && await manager.existsBy(ApiKey, { id: userId })) {
        throw new ApiKeyAccountNameError(userId);
      }

      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined) continue;
        before[key] = (user as unknown as Record<string, unknown>)[key];
        after[key] = value;
      }

      if (changes.extensiveDataProcessing === false) {
        await new WrappedService(manager).deleteWrappedForUser(userId);
        await new QuickBuyService(manager).deleteSpotsOfUser(userId);
      }

      const diff = UserService.diffForAudit(before, after);
      if (!diff) return;
      await manager.update(User, userId, after as typeof changes);
      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_UPDATE,
        entityType: AuditEntityType.USER,
        entityId: userId,
        changes: diff,
      });
      // Members sign in through GEWIS, so their address does not give access to the account.
      if (diff.email && LocalUserTypes.includes(user.type) && !UserService.isSameEmail(user.email, changes.email)) {
        // A link sent to the old mailbox would otherwise still set a new password.
        await manager.delete(ResetToken, { userId });
        if (user.email) {
          await Notifier.getInstance().notify({
            type: NotificationTypes.ChangedEmail,
            userId,
            params: new ChangedEmailOptions(),
            recipient: user.email,
          }, manager);
        }
      }
    });
  }

  /**
   * Update a user with the data of an outside source, such as GEWISDB, and make the account active.
   * While a payout request of the user waits for a decision, `active` keeps its value and only the
   * other fields change.
   * @param userId - The user to update.
   * @param fields - The fields to update.
   * @param actor - Who makes the change, recorded in the audit log.
   * @returns The user as stored now, or undefined when they do not exist or are deleted.
   */
  public async updateAndActivate(
    userId: number,
    fields: Pick<UpdateUserRequest, 'firstName' | 'lastName' | 'email' | 'ofAge' | 'canGoIntoDebt'>
    & Partial<Pick<User, 'tosRequired'>>,
    actor: AuditActor,
  ): Promise<User | undefined> {
    return runInTransactionWithLockedUsers(this.manager, [userId], async (manager) => {
      const user = await manager.findOne(User, UserService.getOptions({ id: userId }));
      if (!user) return undefined;
      const staysInactive = !user.active
        && await new PayoutRequestService(manager).hasOpenPayoutRequest(userId);
      await new UserService(manager)
        .patchUser(userId, staysInactive ? fields : { ...fields, active: true }, actor);
      return manager.findOne(User, UserService.getOptions({ id: userId }));
    });
  }

  /**
   * Accept the ToS for the user with the given ID.
   * @param userId - ID of the user to accept the ToS for.
   * @param params - The accepted version, which must be the current one, and the consent to extensive data processing.
   * @returns The result of processing the request
   * @throws OpenPayoutRequestError when a payout request of the user that closes their account waits
   * for a decision. A request without `closeAccount` does not matter.
   */
  public async acceptToS(userId: number, params: AcceptTosRequest): Promise<AcceptTosResult> {
    const currentVersion = await TermsOfServiceService.getCurrentVersion();
    if (params.version !== currentVersion) return AcceptTosResult.NOT_CURRENT_VERSION;

    return runInTransactionWithLockedUsers(this.manager, [userId], async (manager) => {
      const user = await manager.findOne(User, UserService.getOptions({ id: userId }));
      if (!user) return AcceptTosResult.USER_NOT_FOUND;

      const existing = await manager.findOne(TermsOfServiceAcceptance, {
        where: { userId, versionNumber: params.version },
      });
      if (existing) return AcceptTosResult.ALREADY_ACCEPTED;
      if (await new PayoutRequestService(manager).hasOpenPayoutRequest(userId, true)) {
        throw new OpenPayoutRequestError(userId);
      }

      await manager.save(TermsOfServiceAcceptance, {
        userId,
        versionNumber: params.version,
      } as TermsOfServiceAcceptance);

      const withdrawsConsent = user.extensiveDataProcessing && !params.extensiveDataProcessing;
      await manager.update(User, userId, {
        extensiveDataProcessing: params.extensiveDataProcessing,
      });
      if (withdrawsConsent) {
        await new WrappedService(manager).deleteWrappedForUser(userId);
        await new QuickBuyService(manager).deleteSpotsOfUser(userId);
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
  }

  /**
   * Combined query to return a users transfers and transactions from the database.
   * Both queries return rows in the order of the combined history, so a page lies within
   * the first `skip + take` rows of each.
   * @param user - The user whose history to return.
   * @param filters - Filter parameters to adhere to
   * @param paginationParameters - Pagination Parameters to adhere to.
   * @param after - Only return mutations after this cursor. Unlike `skip`, this keeps deep
   * pages cheap, and inserted mutations do not shift the next page.
   * @throws UnknownFinancialMutationCursorError if the cursor's mutation does not exist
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
   * Checks whether the two users are both members of at least one non-deleted organ.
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
   * Change a user's type and record it. Only the columns that depend on the type are written, so an
   * outdated `user` cannot undo other changes, such as becoming inactive for a payout request.
   * @param user - The user to change. Its type and expiry are updated in place.
   * @param toType - The new user type.
   * @param actor - The user making the change, recorded in the audit log.
   */
  public async updateUserType(user: User, toType: UserType, actor: User) {
    const fromType = user.type;
    const changes = {
      type: toType,
      ...(toType === UserType.MEMBER ? { expiryDate: null, expiryNotificationSent: false } : {}),
    };
    await runInTransaction(this.manager, async (manager) => {
      await manager.update(User, user.id, changes);
      Object.assign(user, changes);

      let removedLocalAuthenticator = false;
      if (toType === UserType.MEMBER) {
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
