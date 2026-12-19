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
 * This is the page of reset-token.
 *
 * @module authentication
 */

import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import BaseEntity from '../base-entity';
import User from '../user/user';

/**
 * Stores password reset tokens independently of one-per-user authenticators so a new reset
 * request cannot invalidate an existing link before it is used or expires.
 *
 * @typedef {BaseEntity} ResetToken
 * @property {User.model} user.required - The user this reset token is for
 * @property {string} hash.required - The hash of the reset token
 * @property {string} expires.required - The end date from which the token is expired
 */
@Entity()
export default class ResetToken extends BaseEntity {
  @Index()
  @Column()
  public userId: number;

  @ManyToOne(() => User, { nullable: false, eager: true })
  @JoinColumn({ name: 'userId' })
  public user: User;

  @Column({
    length: 128,
  })
  public hash: string;

  @Column({
    type: 'datetime',
    default: () => 'CURRENT_TIMESTAMP',
  })
  public expires: Date;
}
