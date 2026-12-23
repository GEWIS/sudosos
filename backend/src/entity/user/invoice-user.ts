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
 * @module invoicing
 */

import {
  Column, Entity, JoinColumn, OneToOne, PrimaryColumn,
} from 'typeorm';

import User from './user';
import BaseEntityWithoutId from '../base-entity-without-id';


export interface InvoiceUserDefaults {
  street: string,
  postalCode: string,
  city: string,
  country: string,
  addressee: string,
}

@Entity()
export default class InvoiceUser extends BaseEntityWithoutId {
  @PrimaryColumn()
  public userId: number;

  @OneToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  public user: User;

  /** Whether invoices should be generated automatically. */
  @Column({
    default: false,
  })
  public automatic: boolean;

  @Column()
  public street: string;

  @Column()
  public postalCode: string;

  @Column()
  public city: string;

  @Column()
  public country: string;
}
