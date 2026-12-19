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
// @ts-ignore
import { filter } from 'ldap-escape';
import log4js, { Logger } from 'log4js';
import { EntityManager, FindOptionsRelations, FindOptionsWhere, In, LessThanOrEqual, MoreThan } from 'typeorm';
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
import UserService, { asUserResponse } from './user-service';
import HashBasedAuthenticationMethod from '../entity/authenticator/hash-based-authentication-method';
import ResetToken from '../entity/authenticator/reset-token';
import LocalAuthenticator from '../entity/authenticator/local-authenticator';
import AuthenticationResetTokenRequest from '../controller/request/authentication-reset-token-request';
import NfcAuthenticator from '../entity/authenticator/nfc-authenticator';
import PinAuthenticator from '../entity/authenticator/pin-authenticator';
import RBACService from './rbac-service';
import Role from '../entity/rbac/role';
import WithManager from '../database/with-manager';
import ServerSettingsStore from '../server-settings/server-settings-store';
import { ISettings } from '../entity/server-setting';
import Config from '../config';
import { applyConfiguredLogLevel } from '../helpers/logging';
import TermsOfServiceService from './terms-of-service-service';
import { DeletedUserError } from '../errors';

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
   */
  private static get BCRYPT_ROUNDS_PIN(): number {
    return Config.get().auth.bcryptRoundsPin;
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
   * Helper function hashes the given string with salt.
   * @param password - password to hash
   */
  public async hashPassword(password: string): Promise<string> {
    const salt = await bcrypt.genSalt(AuthenticationService.BCRYPT_ROUNDS);
    return Promise.resolve(bcrypt.hash(password, salt));
  }

  /**
   * Helper function hashes a PIN with fewer rounds for better performance.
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
        // Not a valid bcrypt hash, skip migration
        return;
      }

      // If the hash uses more rounds than the target, migrate it
      if (currentRounds > AuthenticationService.BCRYPT_ROUNDS_PIN) {
        const newHash = await this.hashPinPassword(pin);
        authenticator.hash = newHash;
        await authenticator.save();
      }
    } catch (error) {
      // Log error but don't throw
      const logger = log4js.getLogger('AuthenticationService');
      logger.warn('authentication.migrate_pin.failed', error);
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
   * @param tokenVersion - Optional token version snapshot to pin instead of reading from the DB.
   */
  public async makeJsonWebToken(
    user: User, roles: Role[], organs: User[], overrideMaintenance: boolean, posId?: number,
    tokenVersion?: number,
  ): Promise<JsonWebToken> {
    const acceptedToS = await TermsOfServiceService.getUserTosStatus(user);
    const resolvedTokenVersion = tokenVersion ?? (await this.getTokenVersion(user.id)) ?? 0;

    return {
      user,
      acceptedToS,
      roles: roles.map((r) => r.name),
      organs,
      overrideMaintenance,
      posId,
      tokenVersion: resolvedTokenVersion,
    };
  }

  /**
   * Returns the current `tokenVersion` for the given user, or `null` if the user
   * does not exist.
   */
  public async getTokenVersion(userId: number): Promise<number | null> {
    const row = await this.manager.getRepository(User).findOne({
      where: { id: userId },
      select: { id: true, tokenVersion: true },
    });
    return row ? row.tokenVersion : null;
  }

  /**
   * Atomically increments a user's `tokenVersion` so all previously issued JWTs
   * for that user are rejected by {@link TokenMiddleware}.
   */
  public async revokeSessions(userId: number): Promise<void> {
    await this.manager.increment(User, { id: userId }, 'tokenVersion', 1);
  }

  /**
   * Function that checks if the provided request corresponds to a valid reset token in the DB.
   * @param request
   */
  public async isResetTokenRequestValid(request: AuthenticationResetTokenRequest):
  Promise<ResetToken | undefined> {
    const user = await User.findOne({
      where: { email: request.accountMail, deleted: false, type: In(LocalUserTypes) },
    });
    if (!user) return undefined;

    const resetTokens = await ResetToken.find({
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
   * @param result - The result of the authentication.
   * @returns The authentication response.
   */
  public static asAuthenticationResponse(
    result: AuthenticationResult,
  ): AuthenticationResponse {
    const { user, roles, organs, organBranding, token, acceptedToS } = result;
    return {
      user: asUserResponse(user, true),
      organs: organs.map((organ) => asUserResponse(organ, false)),
      organBranding: (organBranding ?? []).map((b) => OrganSettingsStore.toBrandingResponse(b)),
      roles: roles.map((r) => r.name),
      token,
      acceptedToS,
      rolesWithPermissions: roles.map((r) => RBACService.asRoleResponse(r)),
    };
  }

  /**
   * Creates a new User and binds it to the ObjectGUID of the provided LDAPUser.
   * Function is ran in a single DB transaction in the context of an EntityManager
   * @param ADUser - The user for which to create a new account.
   */
  public async createUserAndBind(ADUser: LDAPUser): Promise<User> {
    let account = Object.assign(new User(), {
      firstName: ADUser.givenName,
      lastName: ADUser.sn,
      type: UserType.MEMBER,
      active: true,
      canGoIntoDebt: true,
      ofAge: false,
    } as User) as User;

    account = await this.manager.save(User, account);
    const auth = await bindUser(this.manager, ADUser, account);
    return auth.user;
  }

  /**
   * Generic function that sets a hash authentication of a user.
   * If the user has no Authentication set it will create the authentication.
   * @param user - The user for which to set the authentication
   * @param pass - Code to set
   * @param Type
   */
  public async setUserAuthenticationHash<T extends HashBasedAuthenticationMethod>(user: User,
    pass: string, Type: new () => T): Promise<T> {
    const repo = this.manager.getRepository(Type);
    let authenticator = await repo.findOne({
      where: { user: { id: user.id } } as FindOptionsWhere<T>,
      relations: { user: true } as FindOptionsRelations<T>,
    });

    // Use lower rounds for PIN authenticators
    const hash = (Type as any).IS_PIN_AUTHENTICATOR === true
      ? await this.hashPinPassword(pass)
      : await this.hashPassword(pass);

    if (authenticator) {
      // We only need to update the hash
      authenticator.hash = hash;
    } else {
      // We must create the authenticator
      authenticator = Object.assign(new Type(), {
        user,
        hash,
      });
    }

    // Save and return
    await repo.save(authenticator as any);
    return authenticator;
  }

  public async setUserAuthenticationNfc<T extends NfcAuthenticator>(user: User,
    nfcCode: string, Type: new () => T): Promise<T> {
    const repo = this.manager.getRepository(Type);
    let authenticator = await repo.findOne({
      where: { user: { id: user.id } } as FindOptionsWhere<T>,
      relations: { user: true } as FindOptionsRelations<T>,
    });

    if (authenticator) {
      // We only need to update the nfcCode
      authenticator.nfcCode = nfcCode;
    } else {
      // We must create the authenticator
      authenticator = Object.assign(new Type(), {
        user,
        nfcCode: nfcCode,
      });
    }

    // Save and return
    await repo.save(authenticator as any);
    return authenticator;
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
    const logger: Logger = log4js.getLogger('LDAP');
    applyConfiguredLogLevel(logger);

    const ldapSettings = getLDAPSettings();
    const client = await getLDAPConnection();

    if (!client || password === '') {
      return undefined;
    }

    // replace all appearances of %u with uid
    const replacerUid = new RegExp('%u', 'g');

    const filterstr = ldapSettings.userFilter.replace(replacerUid, filter`${uid}`);

    let ADUser: LDAPUser;
    // Get user data
    try {
      const { searchEntries } = await client.search(ldapSettings.base, {
        scope: 'sub',
        filter: filterstr,
        explicitBufferAttributes: ['objectGUID'],
      });
      if (searchEntries[0]) {
        ADUser = userFromLDAP(searchEntries[0] as any as LDAPResult);
      } else {
        logger.trace('authentication.ldap_user_not_found');
        return undefined;
      }
    } catch (error) {
      logger.error('authentication.ldap_search.failed', error);
      await client.unbind();
      return undefined;
    }

    // EXTRACT ROLES FROM GROUPS
    if (ADUser.mail === '' || ADUser.dn === '' || !ADUser) {
      logger.trace('authentication.ldap_user_invalid');
      return undefined;
    }

    // Bind user.
    try {
      await client.bind(ADUser.dn, password);
    } catch (ex) {
      logger.trace('authentication.ldap_bind.failed', ex);
      return undefined;
    } finally {
      await client.unbind();
    }

    // At this point the user is authenticated.
    const authenticator: LDAPAuthenticator = await this.manager.findOne(LDAPAuthenticator, {
      where: { UUID: ADUser.objectGUID },
      relations: UserService.getRelations<LDAPAuthenticator>(),
    });

    // If there is no user associated with the GUID we create the user and bind it.
    if (authenticator) return authenticator.user.deleted ? undefined : authenticator.user;
    return onNewUser(ADUser);
  }

  /**
   * Get a list of all organs this user is a member of.
   * @param user
   */
  public async getMemberAuthenticators(user: User): Promise<User[]> {
    const users = (await this.manager.find(OrganMembership, { where: { user: { id: user.id } }, relations: {
      organ: true,
    } }))
      .map((auth) => auth.organ);

    users.push(user);
    return users;
  }

  /**
   * Gives the array of users membership to the organ.
   * Used for shared accounts. Note that this replaces the
   * existing memberships for this organ.
   * @param users - The users that gain membership.
   * @param organ - The organ account that the users become members of.
   */
  public async setMemberAuthenticator(users: User[], organ: User) {
    // Get existing memberships BEFORE deleting anything
    const existingMemberships = await this.manager
      .find(OrganMembership, { where: { organ: { id: organ.id } } });
    
    // Build a map of userId -> index for existing members
    const existingIndices = new Map<number, number>();
    existingMemberships.forEach(m => existingIndices.set(m.userId, m.index));
    
    // Track which indices are used (by users staying in the organ)
    const usedIndices = new Set<number>();
    
    // Determine which users are staying (in both old and new lists)
    const newUserIds = new Set(users.map(u => u.id));
    const stayingUserIds = existingMemberships
      .filter(m => newUserIds.has(m.userId))
      .map(m => m.userId);
    
    // Reserve indices for staying users
    stayingUserIds.forEach(userId => {
      const index = existingIndices.get(userId)!;
      usedIndices.add(index);
    });
    
    // Helper to find lowest available index
    const findLowestAvailable = (): number => {
      let index = 0;
      while (usedIndices.has(index)) index++;
      return index;
    };

    // Now delete all existing memberships
    if (existingMemberships.length !== 0) {
      await this.manager.delete(OrganMembership, { organ });
    }

    const promises: Promise<OrganMembership>[] = [];

    // First, recreate memberships for staying users with their preserved indices
    // This ensures their indices are definitely in usedIndices before processing new users
    users.filter(user => existingIndices.has(user.id)).forEach((user) => {
      const index = existingIndices.get(user.id)!;
      
      const authenticator = Object.assign(new OrganMembership(), {
        userId: user.id,
        organId: organ.id,
        index,
      });
      promises.push(this.manager.save(OrganMembership, authenticator));
    });

    // Then, create memberships for new users with lowest available indices
    // This makes it impossible for new users to get an index that belongs to a staying user
    users.filter(user => !existingIndices.has(user.id)).forEach((user) => {
      const index = findLowestAvailable();
      usedIndices.add(index);
      
      const authenticator = Object.assign(new OrganMembership(), {
        userId: user.id,
        organId: organ.id,
        index,
      });
      promises.push(this.manager.save(OrganMembership, authenticator));
    });

    await Promise.all(promises);
  }

  /**
   * Resets the user local authenticator if token matches stored hash
   * @param resetToken - The stored reset token
   * @param token - Passcode of the reset token
   * @param newPassword - New password to set for the authentication
   */
  public async resetLocalUsingToken(resetToken: ResetToken,
    token: string, newPassword: string): Promise<LocalAuthenticator | undefined> {
    const auth = await this.setUserAuthenticationHash(
      resetToken.user, newPassword, LocalAuthenticator,
    );
    await this.manager.delete(ResetToken, { userId: resetToken.userId });
    await this.revokeSessions(resetToken.userId);
    return auth;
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
   * @param user
   */
  public async createResetToken(user: User): Promise<ResetTokenInfo> {
    const now = new Date();
    await this.manager.delete(ResetToken, { userId: user.id, expires: LessThanOrEqual(now) });

    const password = randomBytes(32).toString('hex');
    const hash = await this.hashPassword(password);
    return this.saveResetToken(this.manager, user, password, hash, now);
  }

  /**
   * Creates a self-service reset token unless the user already requested one within the cooldown
   * window or has reached the maximum number of active reset tokens.
   * @param user
   */
  public async requestResetToken(user: User): Promise<ResetTokenInfo | null> {
    return AuthenticationService.withResetRequestLock(user.id, async () => {
      const precheckNow = new Date();
      const precheckActive = await this.manager.find(ResetToken, {
        where: { userId: user.id, expires: MoreThan(precheckNow) },
        order: { createdAt: 'DESC' },
      });
      if (this.isResetRequestSuppressed(precheckActive, precheckNow)) {
        return null;
      }

      // Hash outside the DB transaction so bcrypt does not hold a connection or row lock.
      const password = randomBytes(32).toString('hex');
      const hash = await this.hashPassword(password);

      const persistIfAllowed = async (
        manager: EntityManager,
        lockRows: boolean,
      ): Promise<ResetTokenInfo | null> => {
        if (lockRows) {
          await manager.createQueryBuilder(User, 'u')
            .setLock('pessimistic_write')
            .where('u.id = :id', { id: user.id })
            .getOne();
        }

        const now = new Date();
        await manager.delete(ResetToken, { userId: user.id, expires: LessThanOrEqual(now) });

        const activeTokens = lockRows
          ? await manager.createQueryBuilder(ResetToken, 'rt')
            .setLock('pessimistic_write')
            .where('rt.userId = :userId', { userId: user.id })
            .andWhere('rt.expires > :now', { now })
            .orderBy('rt.createdAt', 'DESC')
            .getMany()
          : await manager.find(ResetToken, {
            where: { userId: user.id, expires: MoreThan(now) },
            order: { createdAt: 'DESC' },
          });

        if (this.isResetRequestSuppressed(activeTokens, now)) {
          return null;
        }

        return this.saveResetToken(manager, user, password, hash, now);
      };

      if (Config.get().database.isSqlite) {
        return persistIfAllowed(this.manager, false);
      }

      return this.manager.transaction((manager) => persistIfAllowed(manager, true));
    });
  }

  /**
   * Created a salted JWT token for the given userId.
   * @param params.user - The user for which to generate the token
   * @param params.context - Authentication context with role manager and token handler
   * @param params.salt - Optional salt for token generation. If not provided, a new salt will be generated.
   * @param params.expiry - Custom expiry time (in seconds). If not set, the default tokenHandler expiry will be used
   * @param params.posId - Optional POS identifier. If provided, creates a lesser token (restricted access).
   * @param params.tokenVersion - Optional token version snapshot to pin instead of reading from the DB.
   * @throws DeletedUserError if the user is soft-deleted.
   */
  public async getSaltedToken(params: {
    user: User;
    context: AuthenticationContext;
    salt?: string;
    expiry?: number;
    posId?: number;
    tokenVersion?: number;
  }): Promise<AuthenticationResult> {
    const { user, context, salt, expiry, posId, tokenVersion } = params;

    // Safety net: login paths already reject deleted users as invalid credentials
    if (user.deleted) throw new DeletedUserError();

    // Update lastSeen locally
    user.lastSeen = new Date();

    // Save in background without awaiting
    this.manager.save(User, user).catch((error) => {
      // Log error but don't block
      const logger: Logger = log4js.getLogger('AuthenticationService');
      logger.error('authentication.save_last_seen.failed', error);
    });

    const [froles, organs] = await Promise.all([
      context.roleManager.getRoles(user, true),
      context.roleManager.getUserOrgans(user),
    ]);
    const roles = froles.filter((role) => role);
    const roleNames = roles.map((r) => r.name);
    const overrideMaintenance = await context.roleManager.can(roleNames, 'override', 'all', 'Maintenance', ['*']);
    const contents = await this.makeJsonWebToken(
      user, roles, organs, overrideMaintenance, posId, tokenVersion,
    );
    const finalSalt = salt || (await bcrypt.genSalt(AuthenticationService.BCRYPT_ROUNDS));
    const token = await context.tokenHandler.signToken(contents, finalSalt, expiry);
    const organBranding = await new OrganSettingsStore(this.manager).getBranding(organs.map((o) => o.id));

    return { user: contents.user, roles, organs: contents.organs, organBranding, token, acceptedToS: contents.acceptedToS };
  }

  public async compareHash(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }
}
