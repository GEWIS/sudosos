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
 * Everything that is specific to GEWIS: logging in with a GEWIS Web token, linking a user to a
 * membership number, and syncing members with GEWISDB. A `MemberUser` stores the link between a
 * {@link users!User | User} and the membership number.
 *
 * @module GEWIS
 * @mergeTarget
 */

import log4js from 'log4js';
import { EntityManager } from 'typeorm';
import User, { UserType } from '../entity/user/user';
import MemberUser from '../entity/user/member-user';
import AuthenticationService from '../service/authentication-service';
import { asNumber } from '../helpers/validators';
import { bindUser, LDAPUser } from '../helpers/ad';
import GewiswebToken from './gewisweb-token';
import WithManager, { runInTransaction } from '../database/with-manager';
import UserService from '../service/user-service';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import { webResponseToUpdate } from './helpers/gewis-helper';

/**
 * The GEWIS-specific module with definitions and helper functions.
 */
export default class Gewis extends WithManager {
  private readonly logger = log4js.getLogger('Gewis');

  public constructor(manager?: EntityManager) {
    super(manager);
    this.configureLogger(this.logger);
  }

  /**
   * This function creates a new user if needed and binds it to a GEWIS number and AD account.
   * @param ADUser - The LDAP entry of the member. Without an m-number, no user is created or bound.
   * @param syncActor - The sync that binds the account instead of the member themselves.
   */
  public async findOrCreateGEWISUserAndBind(
    ADUser: LDAPUser, syncActor?: SystemActor,
  ): Promise<User> {
    // The employeeNumber is the leading truth for m-number.
    if (!ADUser.mNumber) return undefined;
    let memberUser: MemberUser | undefined;

    try {
      const memberId = asNumber(ADUser.mNumber);
      memberUser = await runInTransaction(this.manager, async (manager) => {
        // Check if Member User already exists.
        const existing = await manager.findOne(MemberUser, {
          where: { memberId },
          relations: { user: true },
        });
        if (existing) {
          // Deleted users may not log in; reject before binding so no authenticator is created
          if (existing.user.deleted) return undefined;
          // If user exists we only have to bind the AD user
          await bindUser(manager, ADUser, existing.user);
          await new AuditService(manager).log(syncActor ?? existing.user, {
            action: AuditAction.USER_SET_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: existing.user.id,
            changes: { authenticator: 'ldap' },
          });
          return existing;
        }
        // If m-account does not exist we create an account and bind it.
        const u = await new AuthenticationService(manager).createUserAndBind(ADUser, syncActor);
        return new Gewis(manager).createMemberUser(u, memberId);
      });
    } catch (error) {
      return undefined;
    }

    return memberUser?.user;
  }

  /**
   * Finds the member user belonging to a GEWIS Web token, or creates it if it does not exist yet.
   * Existing users are updated with the token data and re-activated.
   * @param token - The verified GEWIS Web token.
   * @returns the member user, or undefined if the user is deleted.
   */
  public async findOrCreateUserFromWeb(token: GewiswebToken): Promise<MemberUser | undefined> {
    let memberUser = await this.manager.findOne(MemberUser, {
      where: { memberId: Number(token.sub) },
      relations: UserService.getRelations<MemberUser>(),
    });
    // Reject before updateUser below re-activates the account
    if (memberUser?.user.deleted) return undefined;

    if (!memberUser) {
      this.logger.info('authentication.gewisweb_user_created');
      memberUser = await this.createUserFromWeb(token);
    } else {
      const update = webResponseToUpdate(token);
      memberUser.user = await new UserService(this.manager).updateUser(
        memberUser.user.id, { ...update, active: true }, memberUser.user,
      );
    }

    // If a LOCAL_USER authenticates through GEWIS, implicitly convert the account back to a MEMBER account
    if (memberUser.user.type === UserType.LOCAL_USER) {
      await new UserService(this.manager).updateUserType(
        memberUser.user, UserType.MEMBER, memberUser.user,
      );
    }
    return memberUser;
  }

  /**
   * Function that creates a SudoSOS user based on the payload provided by the GEWIS Web token.
   */
  public async createUserFromWeb(token: GewiswebToken): Promise<MemberUser> {
    const user = Object.assign(new User(), {
      firstName: token.given_name,
      lastName: (token.middle_name ? `${token.middle_name} ` : '') + token.family_name,
      type: UserType.MEMBER,
      active: true,
      email: token.email,
      ofAge: token.is_18_plus,
      canGoIntoDebt: true,
    } as User) as User;
    const memberId = Number(token.sub);

    return runInTransaction(this.manager, async (manager) => {
      const u = await manager.save(user);
      const memberUser = await new Gewis(manager).createMemberUser(u, memberId);
      await new AuditService(manager).log(u, {
        action: AuditAction.USER_CREATE,
        entityType: AuditEntityType.USER,
        entityId: u.id,
        changes: { type: UserType[u.type] },
      });
      return memberUser;
    });
  }

  /**
   * Function that turns a local User into a Member User.
   * @param user - The local user
   * @param memberId - Member ID of the user (e.g., GEWIS member ID)
   */
  public async createMemberUser(user: User, memberId: number): Promise<MemberUser> {
    const memberUser = Object.assign(new MemberUser(), {
      user,
      memberId,
    });

    await this.manager.save(memberUser);
    // 09-08-2022 (Roy): code block below (temporarily) disabled, because the huge amount of queries
    // in this chain makes the request too slow for the test suite
    //
    // // This would be the place to make a PIN Code and mail it to the user.
    // // This is not meant for production code
    // await AuthenticationService
    //   .setUserAuthenticationHash<PinAuthenticator>(user, memberId.toString(), PinAuthenticator);

    return memberUser;
  }
}
