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
 * @module internal/services
 */

import bcrypt from 'bcrypt';
import { escapeFilter } from 'ldapts';
import { DeepPartial, EntityManager, FindOptionsRelations, FindOptionsWhere, LessThanOrEqual, MoreThan } from 'typeorm';
import { randomBytes } from 'crypto';
import OrganSettingsStore, { OrganBranding } from '../organ-settings/organ-settings-store';
import User, { LocalUserTypes, TermsOfServiceStatus, UserType } from '../entity/user/user';
import JsonWebToken from '../authentication/json-web-token';
import AuthenticationResponse from '../controller/response/authentication-response';
import TokenHandler from '../authentication/token-handler';
import RoleManager from '../rbac/role-manager';
import LDAPAuthenticator from '../entity/authenticator/ldap-authenticator';
import OrganMembership from '../entity/organ/organ-membership';
import { bindUser, getLDAPConnection, getLDAPSettings, LDAPResult, LDAPUser, userFromLDAP } from '../helpers/ad';
import UserService from './user-service';
import HashBasedAuthenticationMethod from '../entity/authenticator/hash-based-authentication-method';
import ResetToken from '../entity/authenticator/reset-token';
import LocalAuthenticator from '../entity/authenticator/local-authenticator';
import AuthenticationResetTokenRequest from '../controller/request/authentication-reset-token-request';
import NfcAuthenticator from '../entity/authenticator/nfc-authenticator';
import PinAuthenticator from '../entity/authenticator/pin-authenticator';
import KeyAuthenticator from '../entity/authenticator/key-authenticator';
import EanAuthenticator from '../entity/authenticator/ean-authenticator';
import MemberUser from '../entity/user/member-user';
import RBACService from './rbac-service';
import Role from '../entity/rbac/role';
import WithManager, { runInTransaction } from '../database/with-manager';
import ServerSettingsStore from '../server-settings/server-settings-store';
import { ISettings } from '../entity/server-setting';
import Config from '../config';
import { getConfiguredLogger } from '../helpers/logging';
import TermsOfServiceService from './terms-of-service-service';
import { ConflictError, DeletedUserError, NotFoundError } from '../errors';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';
import AuditService, { AuditActor } from './audit-service';
import PointOfSaleService from './point-of-sale-service';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import AuthenticationMethod from '../entity/authenticator/authentication-method';

export interface AuthenticationContext {
  tokenHandler: TokenHandler,
  roleManager: RoleManager,
}

export interface ResetTokenInfo {
  resetToken: ResetToken,
  password: string,
}

export interface AuthenticationResult {
  user: User,
  roles: Role[],
  organs: User[],
  /**
   * The theme of each of the user's organs that has one.
   */
  organBranding?: OrganBranding[],
  token: string,
  acceptedToS: TermsOfServiceStatus,
}

const BCRYPT_MIN_ROUNDS = 4;

/**
 * The authentication service is responsible for verifying user authentications and handing out json web tokens.
 */
export default class AuthenticationService extends WithManager {
  /**
   * Amount of salt rounds to use.
   */
  private static get BCRYPT_ROUNDS(): number {
    return Config.get().auth.bcryptRounds;
  }

  /**
   * Amount of salt rounds to use for PIN authentication (lower for performance).
   * Bcrypt silently raises lower values to its minimum. Without the same minimum here, every hash
   * would look outdated and every login would rehash the PIN.
   */
  private static get BCRYPT_ROUNDS_PIN(): number {
    return Math.max(Config.get().auth.bcryptRoundsPin, BCRYPT_MIN_ROUNDS);
  }

  /**
   * ResetToken expiry time in seconds
   */
  private RESET_TOKEN_EXPIRES: () => number =
    () => Config.get().auth.resetTokenExpiresInSeconds;

  /**
   * Minimum seconds between self-service reset token requests for the same user.
   */
  private RESET_TOKEN_COOLDOWN: () => number =
    () => Config.get().auth.resetTokenCooldownSeconds;

  /**
   * Maximum number of active (unexpired) reset tokens kept per user.
   */
  private MAX_ACTIVE_RESET_TOKENS: () => number =
    () => Config.get().auth.maxActiveResetTokens;

  /**
   * Per-user promise chains that serialize concurrent self-service reset requests within one
   * process so parallel calls cannot bypass cooldown/cap or trigger duplicate bcrypt work.
   */
  private static readonly resetRequestLocks = new Map<number, Promise<void>>();

  private static async withResetRequestLock<T>(
    userId: number,
    work: () => Promise<T>,
  ): Promise<T> {
    const previous = AuthenticationService.resetRequestLocks.get(userId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    AuthenticationService.resetRequestLocks.set(userId, tail);

    await previous;
    try {
      return await work();
    } finally {
      release();
      if (AuthenticationService.resetRequestLocks.get(userId) === tail) {
        AuthenticationService.resetRequestLocks.delete(userId);
      }
    }
  }

  /**
   * Hashes the given string with a salt.
   * @param password - password to hash
   */
  public async hashPassword(password: string): Promise<string> {
    const salt = await bcrypt.genSalt(AuthenticationService.BCRYPT_ROUNDS);
    return Promise.resolve(bcrypt.hash(password, salt));
  }

  /**
   * Hashes a PIN with fewer rounds for better performance.
   * @param pin - PIN code to hash
   */
  public async hashPinPassword(pin: string): Promise<string> {
    const salt = await bcrypt.genSalt(AuthenticationService.BCRYPT_ROUNDS_PIN);
    return Promise.resolve(bcrypt.hash(pin, salt));
  }

  /**
   * Extracts the bcrypt rounds from a hash string.
   * Bcrypt hash format: $2b$rounds$salt+hash
   * @param hash - The bcrypt hash string
   * @returns The number of rounds used, or null if not a valid bcrypt hash
   */
  private extractBcryptRounds(hash: string): number | null {
    // Bcrypt hash format: $2b$10$... where 10 is the rounds (2 digits)
    if (!hash || hash.length < 7 || !hash.startsWith('$2')) {
      return null;
    }
    const roundsStr = hash.substring(4, 6);
    const rounds = parseInt(roundsStr, 10);
    return Number.isNaN(rounds) ? null : rounds;
  }

  /**
   * Migrates a PIN authenticator to use the new bcrypt rounds if needed.
   * This is called asynchronously and does not block authentication.
   * @param authenticator - The PIN authenticator to potentially migrate
   * @param pin - The plain text PIN (only used if migration is needed)
   */
  private async migratePinAuthenticatorIfNeeded(
    authenticator: PinAuthenticator,
    pin: string,
  ): Promise<void> {
    try {
      const currentRounds = this.extractBcryptRounds(authenticator.hash);
      if (currentRounds === null) {
        return;
      }

      if (currentRounds > AuthenticationService.BCRYPT_ROUNDS_PIN) {
        const newHash = await this.hashPinPassword(pin);
        authenticator.hash = newHash;
        await this.manager.save(PinAuthenticator, authenticator);
      }
    } catch (error) {
      // The login already succeeded with the old hash, so a failed rehash must not fail it.
      getConfiguredLogger('AuthenticationService').warn('authentication.migrate_pin.failed', error);
    }
  }

  /**
   * Creates the corresponding token-content of the given user in the given context.
   * @param user - The user for which to generate the token-content
   * @param roles - The roles this user has
   * @param organs - The organs this user belongs to
   * @param overrideMaintenance - If the token should be able to access all endpoints
   * in maintenance mode
   * @param posId - Optional POS identifier. If provided, creates a lesser token (restricted access).
   * @param posTokenVersion - The point of sale token version to carry over when refreshing. When
   * omitted, the current version is read from the database.
   */
  public async makeJsonWebToken(
    user: User, roles: Role[], organs: User[], overrideMaintenance: boolean, posId?: number,
    posTokenVersion?: number,
  ): Promise<JsonWebToken> {
    const acceptedToS = await new TermsOfServiceService(this.manager).getUserTosStatus(user);
    const pointOfSaleToken = posId !== undefined || user.type === UserType.POINT_OF_SALE;
    let tokenVersion: number | undefined;
    if (pointOfSaleToken) {
      // A refresh carries the presented token's version; it must not pick up one from an unpair
      // that committed after the presented token passed validation.
      const version = posTokenVersion
        ?? await new PointOfSaleService(this.manager).getTokenVersion(posId, user);
      tokenVersion = version ?? 0;
    }

    return {
      user,
      acceptedToS,
      roles: roles.map((r) => r.name),
      roleIds: roles.map((r) => r.id),
      organs,
      overrideMaintenance,
      posId,
      ...(tokenVersion === undefined ? {} : { posTokenVersion: tokenVersion }),
    };
  }

  /**
   * Checks if the provided request corresponds to a valid reset token in the DB.
   */
  public async isResetTokenRequestValid(request: AuthenticationResetTokenRequest):
  Promise<ResetToken | undefined> {
    const user = await this.manager.findOne(User, UserService.getOptions({
      email: request.accountMail,
      type: LocalUserTypes,
    }));
    if (!user) return undefined;

    const resetTokens = await this.manager.find(ResetToken, {
      where: { userId: user.id },
      relations: { user: true },
      order: { createdAt: 'DESC' },
    });
    if (resetTokens.length === 0) return undefined;

    // Compare against every stored token so an earlier valid link still works and response timing
    // does not vary sharply by token position.
    const matches = await Promise.all(
      resetTokens.map((candidate) => this.compareHash(request.token, candidate.hash)),
    );
    const matchIndex = matches.findIndex(Boolean);
    return matchIndex >= 0 ? resetTokens[matchIndex] : undefined;
  }

  public static isTokenExpired(resetToken: ResetToken) {
    return (resetToken.expires <= new Date());
  }

  /**
   * Converts the internal object representation to an authentication response, which can be
   * returned in the API response.
   */
  public static asAuthenticationResponse(
    result: AuthenticationResult,
  ): AuthenticationResponse {
    const { user, roles, organs, organBranding, token, acceptedToS } = result;
    return {
      user: UserService.asUserResponse(user, true),
      organs: organs.map((organ) => UserService.asUserResponse(organ, false)),
      organBranding: (organBranding ?? []).map((b) => OrganSettingsStore.asOrganBrandingResponse(b)),
      token,
      acceptedToS,
      rolesWithPermissions: roles.map((r) => RBACService.asRoleResponse(r)),
    };
  }

  /**
   * Creates a new User and binds it to the ObjectGUID of the provided LDAPUser.
   * Function is ran in a single DB transaction in the context of an EntityManager
   * @param ADUser - The user for which to create a new account.
   * @param syncActor - The sync that creates the account instead of the new user themselves.
   */
  public async createUserAndBind(
    ADUser: LDAPUser, syncActor?: SystemActor,
  ): Promise<User> {
    const account = Object.assign(new User(), {
      firstName: ADUser.givenName,
      lastName: ADUser.sn,
      type: UserType.MEMBER,
      active: true,
      canGoIntoDebt: true,
      ofAge: false,
    } as User) as User;

    return runInTransaction(this.manager, async (manager) => {
      const saved = await manager.save(User, account);
      const auth = await bindUser(manager, ADUser, saved);
      await new AuditService(manager).log(syncActor ?? saved, {
        action: AuditAction.USER_CREATE,
        entityType: AuditEntityType.USER,
        entityId: saved.id,
        changes: { type: UserType[saved.type] },
      });
      return auth.user;
    });
  }

  /**
   * The audit log kind of an authenticator class.
   */
  private static authenticatorKind(Type: new () => AuthenticationMethod): string {
    const kinds = new Map<new () => AuthenticationMethod, string>([
      [PinAuthenticator, 'pin'],
      [LocalAuthenticator, 'local'],
      [KeyAuthenticator, 'key'],
      [NfcAuthenticator, 'nfc'],
    ]);
    return kinds.get(Type);
  }

  private async saveAuthenticationHash<T extends HashBasedAuthenticationMethod>(
    manager: EntityManager, user: User, hash: string, Type: new () => T,
  ): Promise<T> {
    const repo = manager.getRepository(Type);
    let authenticator = await repo.findOne({
      where: { user: { id: user.id } } as FindOptionsWhere<T>,
      relations: { user: true } as FindOptionsRelations<T>,
    });

    if (authenticator) {
      authenticator.hash = hash;
    } else {
      authenticator = Object.assign(new Type(), {
        user,
        hash,
      });
    }

    // TypeORM asks for DeepPartial even when saving a loaded entity.
    await repo.save(authenticator as unknown as DeepPartial<T>);
    return authenticator;
  }

  /**
   * Generic function that sets a hash authentication of a user.
   * If the user has no Authentication set it will create the authentication.
   * @param user - The user for which to set the authentication
   * @param pass - Code to set
   * @param Type - The authenticator entity to store the hash in. A PIN is hashed with fewer rounds.
   * @param actor - The user recorded in the audit log
   */
  public async setUserAuthenticationHash<T extends HashBasedAuthenticationMethod>(user: User,
    pass: string, Type: new () => T, actor: User): Promise<T> {
    const kind = AuthenticationService.authenticatorKind(Type);
    const hash = kind === 'pin'
      ? await this.hashPinPassword(pass)
      : await this.hashPassword(pass);

    return runInTransaction(this.manager, async (manager) => {
      const authenticator = await this.saveAuthenticationHash(manager, user, hash, Type);
      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_SET_AUTHENTICATOR,
        entityType: AuditEntityType.USER,
        entityId: user.id,
        changes: { authenticator: kind },
      });
      return authenticator;
    });
  }

  /**
   * Sets the NFC authenticator of a user. Does nothing if the user already has this code.
   * @param user - The user for which to set the authentication
   * @param nfcCode - NFC code to set
   * @param Type - The authenticator entity to store the code in
   * @param actor - The user recorded in the audit log
   * @throws ConflictError if the code belongs to another user.
   * @throws NotFoundError if the user is deleted.
   */
  public async setUserAuthenticationNfc<T extends NfcAuthenticator>(user: User,
    nfcCode: string, Type: new () => T, actor: User): Promise<T> {
    const kind = AuthenticationService.authenticatorKind(Type);

    return runInTransactionWithLockedUsers(this.manager, [user.id], async (manager) => {
      // The user can be deleted after the caller loaded them. A card linked after that would stay
      // in use without anyone being able to sign in with it.
      if (!await manager.exists(User, UserService.getOptions({ id: user.id }))) {
        throw new NotFoundError(`User ${user.id} does not exist.`);
      }

      const repo = manager.getRepository(Type);
      const holder = await repo.findOne({
        where: { nfcCode } as FindOptionsWhere<T>,
        relations: { user: true } as FindOptionsRelations<T>,
      });
      if (holder) {
        if (holder.userId !== user.id) throw new ConflictError('NFC code belongs to another user.');
        return holder;
      }

      let authenticator = await repo.findOne({
        where: { user: { id: user.id } } as FindOptionsWhere<T>,
        relations: { user: true } as FindOptionsRelations<T>,
      });

      if (authenticator) {
        authenticator.nfcCode = nfcCode;
      } else {
        authenticator = Object.assign(new Type(), {
          user,
          nfcCode,
        });
      }

      // TypeORM asks for DeepPartial even when saving a loaded entity.
      await repo.save(authenticator as unknown as DeepPartial<T>);
      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_SET_AUTHENTICATOR,
        entityType: AuditEntityType.USER,
        entityId: user.id,
        changes: { authenticator: kind },
      });
      return authenticator;
    });
  }



  /**
   * Looks up a local account by email for password login. Emails are compared
   * case-insensitively and trimmed; inactive local admins are not returned.
   * @param accountMail - The email entered at login.
   */
  public async getLocalUserForLogin(accountMail: string): Promise<User | undefined> {
    const normalizedMail = accountMail?.trim().toLowerCase();
    if (!normalizedMail) return undefined;
    return this.manager.createQueryBuilder(User, 'user')
      .where('LOWER(user.email) = :email', { email: normalizedMail })
      .andWhere('user.deleted = :deleted', { deleted: false })
      .andWhere('user.type IN (:...types)', { types: LocalUserTypes })
      .andWhere('(user.type != :adminType OR user.active = :active)', {
        adminType: UserType.LOCAL_ADMIN,
        active: true,
      })
      .getOne();
  }

  public async getLocalUserForReset(accountMail: string): Promise<User | undefined> {
    return this.manager.findOne(User, UserService.getOptions({
      email: accountMail,
      type: UserType.LOCAL_USER,
    }));
  }

  public async getPinAuthenticator(userId: number): Promise<PinAuthenticator | undefined> {
    return this.manager.findOne(PinAuthenticator, {
      where: { user: { id: userId } },
      relations: UserService.getRelations<PinAuthenticator>(),
    });
  }

  public async getLocalAuthenticator(userId: number): Promise<LocalAuthenticator | undefined> {
    return this.manager.findOne(LocalAuthenticator, {
      where: { user: { id: userId } },
      relations: UserService.getRelations<LocalAuthenticator>(),
    });
  }

  /**
   * Looks up the key authenticator of a user or point of sale user.
   * @param userId - The user to look up.
   */
  public async getKeyAuthenticator(userId: number): Promise<KeyAuthenticator | undefined> {
    return this.manager.findOne(KeyAuthenticator, {
      where: { user: { id: userId } },
      relations: UserService.getRelations<KeyAuthenticator>({ pos: true }),
    });
  }

  /**
   * Looks up a non-deleted user's NFC authenticator by code.
   * @param nfcCode - The NFC code to look up.
   */
  public async getNfcAuthenticator(nfcCode: string): Promise<NfcAuthenticator | undefined> {
    return this.manager.findOne(NfcAuthenticator, {
      where: { nfcCode, user: { deleted: false } },
      relations: UserService.getRelations<NfcAuthenticator>(),
    });
  }

  public async hasNfcAuthenticator(userId: number): Promise<boolean> {
    return this.manager.exists(NfcAuthenticator, { where: { userId } });
  }

  /**
   * Deletes the user's NFC authenticator, if any.
   * @param userId - The user whose NFC authenticator to remove.
   * @param actor - The user recorded in the audit log
   */
  public async deleteNfcAuthenticator(userId: number, actor: User): Promise<void> {
    await runInTransaction(this.manager, async (manager) => {
      const { affected } = await manager.delete(NfcAuthenticator, userId);
      if (!affected) return;
      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_DELETE_AUTHENTICATOR,
        entityType: AuditEntityType.USER,
        entityId: userId,
        changes: { authenticator: AuthenticationService.authenticatorKind(NfcAuthenticator) },
      });
    });
  }

  /**
   * Deletes the user's key authenticator, if any.
   * @param userId - The user whose key authenticator to remove.
   * @param actor - The user recorded in the audit log
   */
  public async deleteKeyAuthenticator(userId: number, actor: User): Promise<void> {
    await runInTransaction(this.manager, async (manager) => {
      const { affected } = await manager.delete(KeyAuthenticator, userId);
      if (!affected) return;
      await new AuditService(manager).log(actor, {
        action: AuditAction.USER_DELETE_AUTHENTICATOR,
        entityType: AuditEntityType.USER,
        entityId: userId,
        changes: { authenticator: AuthenticationService.authenticatorKind(KeyAuthenticator) },
      });
    });
  }

  /**
   * Looks up a non-deleted user's EAN authenticator by code.
   * @param eanCode - The EAN code to look up.
   */
  public async getEanAuthenticator(eanCode: string): Promise<EanAuthenticator | undefined> {
    return this.manager.findOne(EanAuthenticator, {
      where: { eanCode, user: { deleted: false } },
      relations: UserService.getRelations<EanAuthenticator>(),
    });
  }

  /**
   * Looks up the user bound to a member ID for member PIN login.
   * @param memberId - The GEWIS member ID.
   */
  public async getUserByMemberId(memberId: number): Promise<User | undefined> {
    const memberUser = await this.manager.findOne(MemberUser, {
      where: { memberId },
      relations: { user: true },
    });
    return memberUser?.user;
  }

  /**
   * Authenticates an LDAP account. A new local account is created in one
   * transaction; the token is issued after that transaction commits.
   * @param accountName - The AD account name.
   * @param password - The AD password.
   * @param context - The authentication context for token issuance.
   * @param onNewUser - Creates the SudoSOS user when no account is bound yet.
   */
  public async ldapLogin(
    accountName: string, password: string, context: AuthenticationContext,
    onNewUser?: (adUser: LDAPUser, manager: EntityManager) => Promise<User>,
  ): Promise<AuthenticationResult | undefined> {
    const service = new AuthenticationService(this.manager);
    const user = await service.LDAPAuthentication(accountName, password, async (adUser) => (
      runInTransaction(this.manager, async (manager) => (
        onNewUser ? onNewUser(adUser, manager) : new AuthenticationService(manager).createUserAndBind(adUser)
      ))
    ));
    if (!user) return undefined;
    return this.getSaltedToken({ user, context });
  }

  /**
   * Authenticates the account against a local password
   * @param pass - The provided password
   * @param authenticator - The stored authentication
   * @param context - AuthenticationContext to use
   * @param posId - Optional POS identifier. If provided, creates a lesser token (restricted access).
   */
  public async HashAuthentication<T extends HashBasedAuthenticationMethod>(pass: string,
    authenticator: T, context: AuthenticationContext, posId?: number)
  : Promise<AuthenticationResult | undefined> {
    if (authenticator.user.deleted) return undefined;

    const valid = await this.compareHash(pass, authenticator.hash);
    if (!valid) return undefined;

    // Migrate PIN authenticators to new bcrypt rounds if needed (non-blocking)
    if ((authenticator.constructor as any).IS_PIN_AUTHENTICATOR === true) {
      void this.migratePinAuthenticatorIfNeeded(authenticator as unknown as PinAuthenticator, pass);
    }

    const expiry = authenticator.user.type === UserType.POINT_OF_SALE ?
      ServerSettingsStore.getInstance().getSetting('jwtExpiryPointOfSale') as ISettings['jwtExpiryPointOfSale']
      : undefined;

    return this.getSaltedToken({ user: authenticator.user, context, posId, expiry });
  }

  /**
   * Authenticates the account against the AD
   * @param uid - The AD account name.
   * @param password - The password user for authentication.
   * @param onNewUser - Callback function when user does not exist in local system.
   */
  public async LDAPAuthentication(uid: string, password: string,
    onNewUser: (ADUser: LDAPUser) => Promise<User>): Promise<User | undefined> {
    const logger = getConfiguredLogger('AuthenticationService');

    if (password === '') return undefined;

    const ldapSettings = getLDAPSettings();
    const client = await getLDAPConnection();
    if (!client) return undefined;

    let ADUser: LDAPUser;
    try {
      // Replace all appearances of %u with the uid.
      const replacerUid = new RegExp('%u', 'g');

      // Use a function, because a replacement string treats `$` patterns such as `$'` specially.
      const filterstr = ldapSettings.userFilter.replace(replacerUid, () => escapeFilter`${uid}`);

      try {
        const { searchEntries } = await client.search(ldapSettings.base, {
          scope: 'sub',
          filter: filterstr,
          explicitBufferAttributes: ['objectGUID'],
        });
        if (!searchEntries[0]) {
          logger.trace('authentication.ldap_user_not_found');
          return undefined;
        }
        ADUser = userFromLDAP(searchEntries[0] as any as LDAPResult);
      } catch (error) {
        logger.error('authentication.ldap_search.failed', error);
        return undefined;
      }

      if (ADUser.mail === '' || ADUser.dn === '') {
        logger.trace('authentication.ldap_user_invalid');
        return undefined;
      }

      try {
        await client.bind(ADUser.dn, password);
      } catch (ex) {
        logger.trace('authentication.ldap_bind.failed', ex);
        return undefined;
      }
    } finally {
      await client.unbind();
    }

    // At this point the user is authenticated.
    const authenticator: LDAPAuthenticator = await this.manager.findOne(LDAPAuthenticator, {
      where: { UUID: ADUser.objectGUID },
      relations: UserService.getRelations<LDAPAuthenticator>(),
    });

    if (authenticator) return authenticator.user.deleted ? undefined : authenticator.user;
    return onNewUser(ADUser);
  }

  /**
   * Get a list of all organs this user is a member of, plus the user itself.
   * Deleted and non-organ entries are left out, as in RoleManager.getUserOrgans.
   */
  public async getMemberAuthenticators(user: User): Promise<User[]> {
    const users = (await this.manager.find(OrganMembership, { where: { user: { id: user.id } }, relations: {
      organ: true,
    } }))
      .map((auth) => auth.organ)
      .filter((organ) => organ.type === UserType.ORGAN && !organ.deleted);

    users.push(user);
    return users;
  }

  /**
   * Gives the array of users membership to the organ.
   * Used for shared accounts. Note that this replaces the
   * existing memberships for this organ.
   * @param users - The users that gain membership.
   * @param organ - The organ account that the users become members of.
   * @param actor - The user or system part recorded in the audit log
   */
  public async setMemberAuthenticator(users: User[], organ: User, actor: AuditActor) {
    await runInTransaction(this.manager, async (manager) => {
      const service = new AuthenticationService(manager);
      const before = await service.replaceMemberships(users, organ);
      const after = [...new Set(users.map((user) => user.id))].sort((a, b) => a - b);
      const changes = AuditService.diff({ memberIds: before }, { memberIds: after });
      if (!changes) return;
      await new AuditService(manager).log(actor, {
        action: AuditAction.ORGAN_UPDATE_MEMBERS,
        entityType: AuditEntityType.USER,
        entityId: organ.id,
        changes,
      });
    });
  }

  /**
   * Decides the index of every new member of an organ, by user id. Staying members keep
   * their index and new members get the lowest free one, so a preserved index is never taken.
   */
  private static planMembershipIndices(
    existingMemberships: readonly OrganMembership[], users: readonly User[],
  ): Map<number, number> {
    const newUserIds = new Set(users.map((user) => user.id));
    const planned = new Map<number, number>();
    for (const { userId, index } of existingMemberships) {
      if (newUserIds.has(userId)) planned.set(userId, index);
    }

    const usedIndices = new Set(planned.values());
    let nextFreeIndex = 0;
    for (const userId of newUserIds) {
      if (planned.has(userId)) continue;
      while (usedIndices.has(nextFreeIndex)) nextFreeIndex++;
      planned.set(userId, nextFreeIndex);
      nextFreeIndex++;
    }
    return planned;
  }

  private async replaceMemberships(users: User[], organ: User): Promise<number[]> {
    // Get existing memberships BEFORE deleting anything
    const existingMemberships = await this.manager
      .find(OrganMembership, { where: { organ: { id: organ.id } } });
    const before = [...new Set(existingMemberships.map((m) => m.userId))]
      .sort((a, b) => a - b);

    if (existingMemberships.length !== 0) {
      await this.manager.delete(OrganMembership, { organ });
    }

    const planned = AuthenticationService.planMembershipIndices(existingMemberships, users);
    await this.manager.save(OrganMembership, Array.from(planned, ([userId, index]) =>
      Object.assign(new OrganMembership(), { userId, organId: organ.id, index })));
    return before;
  }

  /**
   * Replaces the user's local password authenticator and deletes their reset tokens.
   * @param resetToken - The stored reset token whose user is reset. The caller must validate the request first.
   * @param newPassword - New password to set for the authentication
   */
  public async resetLocalUsingToken(
    resetToken: ResetToken, newPassword: string,
  ): Promise<LocalAuthenticator | undefined> {
    const hash = await this.hashPassword(newPassword);
    return runInTransaction(this.manager, async (manager) => {
      const auth = await this.saveAuthenticationHash(manager, resetToken.user, hash, LocalAuthenticator);
      await manager.delete(ResetToken, { userId: resetToken.userId });
      await new AuditService(manager).log(resetToken.user, {
        action: AuditAction.USER_RESET_PASSWORD,
        entityType: AuditEntityType.USER,
        entityId: resetToken.user.id,
      });
      return auth;
    });
  }

  private isResetRequestSuppressed(activeTokens: ResetToken[], now: Date): boolean {
    const cooldownMs = this.RESET_TOKEN_COOLDOWN() * 1000;
    if (
      cooldownMs > 0
      && activeTokens.length > 0
      && now.getTime() - activeTokens[0].createdAt.getTime() < cooldownMs
    ) {
      return true;
    }

    const maxActive = this.MAX_ACTIVE_RESET_TOKENS();
    return maxActive > 0 && activeTokens.length >= maxActive;
  }

  private async saveResetToken(
    manager: EntityManager,
    user: User,
    password: string,
    hash: string,
    now: Date,
  ): Promise<ResetTokenInfo> {
    const expiration = now.getTime() + this.RESET_TOKEN_EXPIRES() * 1000;
    const resetToken = Object.assign(new ResetToken(), {
      userId: user.id,
      user,
      hash,
      expires: new Date(expiration),
    });
    await manager.save(ResetToken, resetToken);

    return {
      resetToken,
      password,
    };
  }

  /**
   * Creates a ResetToken for the given user without invalidating existing unexpired tokens.
   */
  public async createResetToken(user: User): Promise<ResetTokenInfo> {
    const now = new Date();
    await this.manager.delete(ResetToken, { userId: user.id, expires: LessThanOrEqual(now) });

    const password = randomBytes(32).toString('hex');
    const hash = await this.hashPassword(password);
    return this.saveResetToken(this.manager, user, password, hash, now);
  }

  /**
   * The unexpired reset tokens of a user, newest first.
   * @param lockRows - Lock the rows until the transaction ends. SQLite does not support row locks.
   */
  private static async findActiveResetTokens(
    manager: EntityManager, userId: number, now: Date, lockRows: boolean,
  ): Promise<ResetToken[]> {
    if (!lockRows) {
      return manager.find(ResetToken, {
        where: { userId, expires: MoreThan(now) },
        order: { createdAt: 'DESC' },
      });
    }
    return manager.createQueryBuilder(ResetToken, 'rt')
      .setLock('pessimistic_write')
      .where('rt.userId = :userId', { userId })
      .andWhere('rt.expires > :now', { now })
      .orderBy('rt.createdAt', 'DESC')
      .getMany();
  }

  /**
   * Checks the request limits again, now that hashing is done, and saves the reset token.
   * @param lockRows - Lock the user and their tokens first, so that another server process
   * cannot pass the same check. Requires a transaction.
   */
  private async persistResetTokenIfAllowed(
    manager: EntityManager, user: User, password: string, hash: string, lockRows: boolean,
  ): Promise<ResetTokenInfo | null> {
    if (lockRows) {
      await manager.createQueryBuilder(User, 'u')
        .setLock('pessimistic_write')
        .where('u.id = :id', { id: user.id })
        .getOne();
    }

    const now = new Date();
    await manager.delete(ResetToken, { userId: user.id, expires: LessThanOrEqual(now) });

    const activeTokens = await AuthenticationService.findActiveResetTokens(manager, user.id, now, lockRows);
    if (this.isResetRequestSuppressed(activeTokens, now)) {
      return null;
    }

    return runInTransaction(manager, async (txManager) => {
      const tokenInfo = await this.saveResetToken(txManager, user, password, hash, now);
      // Anyone who knows the email address can request a reset, so the account owner is not the actor.
      await new AuditService(txManager).log(SystemActor.PASSWORD_RESET_REQUEST, {
        action: AuditAction.USER_REQUEST_PASSWORD_RESET,
        entityType: AuditEntityType.USER,
        entityId: user.id,
      });
      return tokenInfo;
    });
  }

  /**
   * Creates a self-service reset token unless the user already requested one within the cooldown
   * window or has reached the maximum number of active reset tokens.
   */
  public async requestResetToken(user: User): Promise<ResetTokenInfo | null> {
    return AuthenticationService.withResetRequestLock(user.id, async () => {
      const precheckNow = new Date();
      const precheckActive = await AuthenticationService
        .findActiveResetTokens(this.manager, user.id, precheckNow, false);
      if (this.isResetRequestSuppressed(precheckActive, precheckNow)) {
        return null;
      }

      // Hash outside the DB transaction so bcrypt does not hold a connection or row lock.
      const password = randomBytes(32).toString('hex');
      const hash = await this.hashPassword(password);

      if (Config.get().database.isSqlite) {
        return this.persistResetTokenIfAllowed(this.manager, user, password, hash, false);
      }

      return runInTransaction(this.manager, (manager) =>
        this.persistResetTokenIfAllowed(manager, user, password, hash, true));
    });
  }

  /**
   * Creates a salted JWT token for the given user.
   * @param params.user - The user for which to generate the token
   * @param params.context - Authentication context with role manager and token handler
   * @param params.salt - Optional salt for token generation. If not provided, a new salt will be generated.
   * @param params.expiry - Custom expiry time (in seconds). If not set, the default tokenHandler expiry will be used
   * @param params.posId - Optional POS identifier. If provided, creates a lesser token (restricted access).
   * @param params.posTokenVersion - The point of sale token version to carry over when refreshing. When
   * omitted, the current version is read from the database.
   * @throws DeletedUserError if the user is soft-deleted.
   */
  public async getSaltedToken(params: {
    user: User;
    context: AuthenticationContext;
    salt?: string;
    expiry?: number;
    posId?: number;
    posTokenVersion?: number;
  }): Promise<AuthenticationResult> {
    const { user, context, salt, expiry, posId, posTokenVersion } = params;

    // Safety net: login paths already reject deleted users as invalid credentials
    if (user.deleted) throw new DeletedUserError();

    user.lastSeen = new Date();

    // Save in background without awaiting. Only this column, because `user` can be outdated by now.
    this.manager.update(User, user.id, { lastSeen: user.lastSeen }).catch((error) => {
      // Log error but don't block
      getConfiguredLogger('AuthenticationService').error('authentication.save_last_seen.failed', error);
    });

    const [froles, organs] = await Promise.all([
      context.roleManager.getRoles(user, true),
      context.roleManager.getUserOrgans(user),
    ]);
    const roles = froles.filter((role) => role);
    const roleNames = roles.map((r) => r.name);
    const overrideMaintenance = await context.roleManager.can(roleNames, 'override', 'all', 'Maintenance', ['*']);
    const contents = await this.makeJsonWebToken(user, roles, organs, overrideMaintenance, posId, posTokenVersion);
    const finalSalt = salt || (await bcrypt.genSalt(AuthenticationService.BCRYPT_ROUNDS));
    const token = await context.tokenHandler.signToken(contents, finalSalt, expiry);
    const organBranding = await new OrganSettingsStore(this.manager).getBranding(organs.map((o) => o.id));

    return { user: contents.user, roles, organs: contents.organs, organBranding, token, acceptedToS: contents.acceptedToS };
  }

  public async compareHash(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }
}
