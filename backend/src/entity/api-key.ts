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
 * An {@link ApiKey} gives another system access to the API, without signing in as someone.
 *
 * ### Sending a key
 * The secret starts with {@link API_KEY_SECRET_PREFIX} and goes in `Authorization: Bearer <secret>`
 * on every request. It is never exchanged for a JWT, so revoking, rolling, expiry and changed
 * scopes apply to the next request. Only its hash is stored.
 *
 * ### Scopes
 * A key can do what its scopes say, whatever its creator may do. A scope is a permission with
 * relation `all`. The scopes are the {@link rbac!Permission | permissions} of a private
 * {@link rbac!Role | Role} (`apiKey: true`), so policies check a key like any other caller.
 * `src/rbac/api-key-scopes.ts` lists what a key may have: nothing that gives someone access.
 *
 * ### Account
 * Each key has its own {@link users!User | User} of type `INTEGRATION`, with the same id and name.
 * That account is the actor in the audit log and the `createdBy` of what the key makes. It never
 * holds money. The key is refused while the account is inactive.
 *
 * Roles assigned to the account do not add to the scopes of the key. `UserService.patchUser` refuses
 * another name, because the name of a key is unique.
 *
 * ### Revoking
 * Revoking deletes the key and its role and closes the account, and closing the account revokes the
 * key. The account stays, so the audit log and `createdBy` keep naming the key.
 *
 * @module api-keys
 * @mergeTarget
 */

import {
  Column, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryColumn,
} from 'typeorm';
import BaseEntityWithoutId from './base-entity-without-id';
import Role from './rbac/role';
import User from './user/user';
import { toDutchDay } from '../helpers/timestamps';

/**
 * Tells a key apart from a JWT, and lets secret scanners recognise a leaked one.
 */
export const API_KEY_SECRET_PREFIX = 'sudosos_';

/**
 * Longest name of a key. Its account stores it in `user.firstName`.
 */
export const API_KEY_NAME_MAX_LENGTH = 64;

/**
 * @typedef {BaseEntityWithoutId} ApiKey
 * @property {integer} id.required - The id of the key, which is also the id of its account
 * @property {string} name.required - The unique name of the key
 * @property {string} prefix.required - The first characters of the secret
 * @property {string} expiresOn - The last day the key works
 * @property {string} lastUsedAt - When the key was last used
 * @property {integer} revision.required - Goes up when someone changes or rolls the key
 */
@Entity()
export default class ApiKey extends BaseEntityWithoutId {
  @PrimaryColumn()
  public id: number;

  @OneToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'id' })
  public user: User;

  @Column({ length: API_KEY_NAME_MAX_LENGTH, unique: true })
  public name: string;

  /**
   * SHA-256 of the secret. The secret is random, so it needs no slow hash, and a plain one can be
   * looked up on every request.
   */
  @Column({ length: 64, unique: true })
  public secretHash: string;

  @Column({ length: 16 })
  public prefix: string;

  /**
   * The last day the key works (`YYYY-MM-DD`, Dutch time), or null when it never expires.
   */
  @Column({ type: 'varchar', length: 10, nullable: true })
  public expiresOn: string | null;

  /**
   * Accurate to a minute, see `ApiKeyService.authenticate`. Null until the current secret is used.
   */
  @Column({ type: 'datetime', nullable: true })
  public lastUsedAt: Date | null;

  /**
   * Guards against overwriting someone else's change. Not `version`, because TypeORM also raises
   * that when a request updates `lastUsedAt`.
   */
  @Column({ default: 1 })
  public revision: number;

  @Column()
  public roleId: number;

  @OneToOne(() => Role, { nullable: false })
  @JoinColumn({ name: 'roleId' })
  public role: Role;

  @Index()
  @Column()
  public createdById: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'createdById' })
  public createdBy: User;

  public get expired(): boolean {
    return this.expiresOn !== null && this.expiresOn < toDutchDay(new Date());
  }
}
