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
 * A `User` is any account with a {@link balance | Balance}: people, organs, vouchers,
 * invoice accounts and points of sale. The `type` column says which kind.
 *
 * ### User types
 * {@link UserType} decides the default roles of an account. Admins can create any type with
 * `POST /users`.
 * - `MEMBER`: a GEWIS member. Created on first GEWIS or LDAP login, or by the LDAP sync. A
 *   {@link MemberUser} stores the member number. Kept up to date by the GEWISDB and LDAP sync.
 * - `LOCAL_USER` and `LOCAL_ADMIN`: accounts managed in SudoSOS, with a local password and an
 *   `expiryDate`. See {@link LocalUserTypes}.
 * - `ORGAN`: a shared account for a committee, fraternity or board, created by the LDAP sync. See
 *   {@link organ!OrganMembership | OrganMembership}.
 * - `INVOICE`: an account that pays by invoice. See {@link invoicing!InvoiceUser | InvoiceUser}.
 * - `POINT_OF_SALE`: the account a {@link catalogue/point-of-sale!PointOfSale | PointOfSale} logs
 *   in as. Hidden from user lists.
 * - `INTEGRATION`: the account of an external system. Created together with the
 *   {@link api-keys!ApiKey | ApiKey} that the system uses, or by the LDAP sync for a service account.
 *
 * ### Authentication
 * The {@link authentication} module holds the authenticators: LDAP, local password, PIN, NFC, EAN,
 * API key and QR code. PIN, NFC, API key and local password are managed under
 * `/users/{id}/authenticator`.
 *
 * ### Roles
 * `RoleManager.getRoles` combines the roles of the user's `type`
 * ({@link rbac!RoleUserType | RoleUserType}), roles assigned directly
 * ({@link rbac!AssignedRole | AssignedRole}), and `Seller` for organ members. See {@link rbac}.
 *
 * ### Closing an account
 * Users are never removed, so past transactions keep their buyer.
 * - `UserService.closeUser` clears `active` and `canGoIntoDebt`, and soft-deletes the user if the
 *   balance is zero and no Stripe deposit to them can still be paid. Unpaid deposits are
 *   cancelled first, and deleting cancels the open payout requests. `DELETE /users/{id}`, the
 *   GEWISDB sync, write-offs and approving a payout request with `closeAccount` use it.
 * - `PointOfSaleService.deletePointOfSale` soft-deletes the `POINT_OF_SALE` account together with
 *   its point of sale.
 * - The LDAP sync deactivates organs and other AD-only accounts, such as integration accounts,
 *   once they are removed from AD, and soft-deletes them once their balance is zero and no Stripe
 *   deposit to them can still be paid.
 *
 * ### Reopening an account
 * An administrator can reopen a closed account with `POST /users/{id}/reopen`
 * (`UserService.reopenUser`), except for the `POINT_OF_SALE` account of a deleted point of sale.
 * - The account comes back inactive and with `canGoIntoDebt` off. Signing in through GEWIS Web or
 *   the nightly GEWISDB sync activates a current member. The nightly LDAP sync activates an organ
 *   or integration account that still has its LDAP authenticator. An administrator has to activate
 *   any other account.
 * - Assigned roles and every way to sign in except the NFC card work again, because
 *   `UserService.closeUser` leaves them alone. The LDAP role sync drops the roles it manages from
 *   deleted users, until its next run after the reopening.
 * - The {@link api-keys!ApiKey | ApiKey} of an integration does not come back, because closing the
 *   account revoked it.
 * - Payout requests that closing cancelled stay cancelled. Reopening also cancels the payment
 *   links that could still be paid: an account only closes at a zero balance, so they are outdated.
 * - A {@link write-offs!WriteOff | WriteOff} stays, so the account returns without the old debt.
 * - `LdapSyncService.down` removes the LDAP authenticator and the organ members before it closes an
 *   account. The LDAP sync skips an account without that authenticator, so a reopened organ stays
 *   without members. If its AD group returns, the sync creates a new organ next to it.
 *
 * ### Payout requests
 * An account is inactive while its {@link payout-requests!PayoutRequest | PayoutRequest} waits for a
 * decision. Nothing makes it active before that: `UserService.updateAndActivate`, which GEWIS Web
 * sign-ins and the GEWISDB and LDAP sync use, only updates the other fields, and
 * `UserService.patchUser` refuses `active: true`. Code that saves a user it loaded earlier would
 * undo this, so update only the columns that change, or lock the user and load them again.
 *
 * ### Terms of service
 * Users of a type in {@link TOSRequired} must accept the terms of service
 * (`POST /users/accept-tos`) before they can use most endpoints. Someone who does not agree can
 * request a payout that also closes their account, see {@link payout-requests!PayoutRequest | PayoutRequest}.
 *
 * For API interactions, refer to the [Swagger Documentation](https://sudosos.gewis.nl/api/api-docs/#/users).
 *
 * @module users
 * @mergeTarget
 */

import {
  Column, Entity, JoinColumn, OneToMany, OneToOne,
} from 'typeorm';
import BaseEntity from '../base-entity';
import UserFineGroup from '../fine/userFineGroup';
import AssignedRole from '../rbac/assigned-role';
import PointOfSale from '../point-of-sale/point-of-sale';
import MemberUser from './member-user';

export enum TermsOfServiceStatus {
  ACCEPTED = 'ACCEPTED',
  NOT_ACCEPTED = 'NOT_ACCEPTED',
  NOT_REQUIRED = 'NOT_REQUIRED',
}

export enum UserType {
  MEMBER = 'MEMBER',
  ORGAN = 'ORGAN',
  LOCAL_USER = 'LOCAL_USER',
  LOCAL_ADMIN = 'LOCAL_ADMIN',
  INVOICE = 'INVOICE',
  POINT_OF_SALE = 'POINT_OF_SALE',
  INTEGRATION = 'INTEGRATION',
}

/**
 * All user types that should be allowed to have a local password.
 */
export const LocalUserTypes = [
  UserType.LOCAL_USER, UserType.LOCAL_ADMIN,
];

/**
 * User types whose accounts are required to accept the terms of service.
 */
export const TOSRequired = [
  UserType.MEMBER, UserType.LOCAL_USER, UserType.LOCAL_ADMIN,
];

/**
 * User types that can be the buyer of a purchase. Organs and integration accounts never buy, and a
 * point of sale account only does in a terminal payment.
 */
export const BuyerUserTypes: UserType[] = [
  UserType.MEMBER, UserType.LOCAL_USER, UserType.LOCAL_ADMIN, UserType.INVOICE,
];

/**
 * User types that are notified when a transaction puts them into debt.
 */
export const NotifyDebtUserTypes: UserType[] = [
  UserType.LOCAL_ADMIN, UserType.LOCAL_USER, UserType.MEMBER,
];

/**
 * User types that a fine round covers by default. Organs never go into debt, and invoice
 * accounts settle theirs with invoices.
 */
export const FineableUserTypes: UserType[] = [
  UserType.MEMBER, UserType.LOCAL_USER,
];

/**
 * User types that can export their personal data: the natural persons with an account
 * they log in to. Organs, points of sale and integrations are not natural persons. Invoice
 * users never log in, and their data is handled by the treasurer.
 */
export const DataExportUserTypes: UserType[] = [
  UserType.MEMBER, UserType.LOCAL_USER, UserType.LOCAL_ADMIN,
];

/**
 * User types eligible to be warned about or charged inactive administrative costs.
 */
export const EligibleInactiveUsers: UserType[] = [
  UserType.LOCAL_USER, UserType.MEMBER,
];

/**
 * All users whose debt can be written off. Invoice accounts are settled with invoices.
 */
export const WriteOffUserTypes: UserType[] = [
  UserType.MEMBER, UserType.LOCAL_USER,
];

/**
 * All users that can request a payout of their balance. A request makes the account inactive, and
 * an inactive local admin cannot log in, so they would lock themselves out. Organs are paid out
 * through seller payouts, invoice accounts are settled with invoices, and point of sale and
 * integration users are system accounts that never hold money.
 */
export const PayoutRequestUserTypes: UserType[] = [
  UserType.MEMBER, UserType.LOCAL_USER,
];

/**
 * **Inactive** (`active: false`): the user can log in, but cannot buy, sell or add money. They can
 * only pay off their exact debt, by top-up or payment link, one payment at a time. Intended for
 * e.g. alumni who have graduated but still have an outstanding debt. A user is also inactive while
 * their payout request waits for a decision, and then no payment can start. An inactive local
 * admin cannot log in at all.
 *
 * **Soft-deleted** (`deleted: true`): the account is archived but the database record
 * is preserved for transaction history. A user can only be soft-deleted once their
 * balance is exactly €0.00; otherwise the account should first be set to inactive. The user
 * of a point of sale has no balance, and is soft-deleted together with the point of sale.
 *
 * @typedef {BaseEntity} User
 * @property {string} firstName.required - First name of the user.
 * @property {string} lastName - Last name of the user.
 * @property {string} nickname - Nickname of the user.
 * @property {boolean} active - Whether the user is active. Defaults to false.
 * @property {boolean} canGoIntoDebt - Whether the user can have a negative balance. Defaults to false
 * @property {boolean} ofAge - Whether the user is 18+ or not.
 * @property {string} email - The email of the user.
 * @property {boolean} deleted - Whether the user was soft-deleted. Defaults to false.
 * @property {string} type.required - The type of user.
 * @property {boolean} productSelfService - Whether organ members can manage this organ's
 *    products and containers without BAC/GEWIS PM. Only meaningful for organ users. Defaults to false.
 */
@Entity()
export default class User extends BaseEntity {
  @Column({
    length: 64,
  })
  public firstName: string;

  @Column({
    length: 64,
    default: '',
  })
  public lastName: string;

  @Column({
    length: 64,
    nullable: true,
  })
  public nickname: string;

  /**
   * Whether this user is active. Inactive users are rejected in new transactions and can only
   * pay off their exact debt, and inactive local admins cannot log in.
   */
  @Column({
    default: false,
  })
  public active: boolean;

  /**
   * Whether this user can have a negative balance
   */
  @Column({
    default: false,
  })
  public canGoIntoDebt: boolean;

  @Column({
    default: false,
  })
  public ofAge: boolean;

  @Column({
    length: 64,
    default: '',
  })
  public email: string;

  /**
   * Whether this user has been soft-deleted. Deletion through UserService requires a balance
   * of exactly €0.00; the record is preserved to maintain transaction history integrity.
   */
  @Column({
    default: false,
  })
  public deleted: boolean;

  @Column({
    type: 'varchar',
    nullable: false,
  })
  public type: UserType;

  @Column({
    default: true,
  })
  public tosRequired: boolean;

  @Column({
    default: false,
  })
  public extensiveDataProcessing: boolean;

  /**
   * When this user was last warned that inactive administrative costs will be charged.
   * The warning only counts while it is newer than the user's last activity.
   */
  @Column({
    type: 'datetime',
    nullable: true,
  })
  public inactiveNotificationSentAt: Date | null;

  @Column({
    type: 'datetime',
    nullable: true,
  })
  public lastSeen: Date | null;

  /**
   * Date at which this account is scheduled to expire. When the date is in the past,
   * the daily expiry CRON deactivates the user. Only set for local user types
   * (see {@link LocalUserTypes}); `null` for all other user types.
   */
  @Column({
    type: 'datetime',
    nullable: true,
  })
  public expiryDate: Date | null;

  /**
   * Whether the near-expiration warning email has already been sent to this user.
   * Set to `true` before the daily notification CRON dispatches the 30-day warning,
   * so the user is notified at most once during the warning window. Reset to `false`
   * when `expiryDate` is changed via PATCH or the account is converted to `MEMBER`.
   */
  @Column({
    default: false,
  })
  public expiryNotificationSent: boolean;

  /**
   * Whether members of this organ can manage its own products and containers
   * (create/update/delete) without going through BAC/GEWIS PM. Only meaningful
   * for {@link UserType.ORGAN}; ignored for all other user types.
   */
  @Column({
    default: false,
  })
  public productSelfService: boolean;

  @OneToOne(() => UserFineGroup, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn()
  public currentFines?: UserFineGroup | null;

  @OneToMany(() => AssignedRole, (role) => role.user)
  public directAssignedRoles: AssignedRole[];

  @OneToOne(() => PointOfSale, (pos) => pos.user)
  public pointOfSale?: PointOfSale;

  @OneToOne(() => MemberUser, (memberUser) => memberUser.user)
  public memberUser?: MemberUser;

  public fullName(): string {
    return User.fullName(this);
  }

  /**
   * Get the full name of the given user.
   * Separate static method, as user objects taken from tokens
   * do not have any class methods.
   */
  public static fullName(user: User): string {
    let name = user.firstName;
    if (user.nickname) name += ` "${user.nickname}"`;
    if (user.lastName) name += ` ${user.lastName}`;
    return name;
  }

  /**
   * Get the name shown to people who only hold a payment link: the first name and
   * the initial of the last name, without the nickname.
   * Separate static method, as user objects taken from tokens
   * do not have any class methods.
   */
  public static publicName(user: User): string {
    const firstName = user.firstName?.normalize('NFC').trim() ?? '';
    const lastName = user.lastName?.normalize('NFC').trim();
    if (!lastName) return firstName;
    const initial = lastName.match(/\p{Lu}/u)?.[0]
      ?? lastName.match(/\p{L}/u)?.[0]?.toLocaleUpperCase();
    if (!initial) return firstName;
    return firstName ? `${firstName} ${initial}.` : `${initial}.`;
  }

  public toString(): string {
    return `${this.fullName()} (SudoSOS ID: ${this.id})`;
  }
}
