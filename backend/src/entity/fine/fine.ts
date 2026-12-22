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
 * This is the module page of fine.
 *
 * @module fines
 */

import { Column, Entity, JoinColumn, ManyToOne, OneToOne } from 'typeorm';
import BaseEntity from '../base-entity';
import Transfer from '../transactions/transfer';
import DineroTransformer, { NullableDineroTransformer } from '../transformer/dinero-transformer';
import { Dinero } from 'dinero.js';
import FineHandoutEvent from './fineHandoutEvent';
import UserFineGroup from './userFineGroup';

@Entity()
export default class Fine extends BaseEntity {
  /**
   * Whether a stored fine report covers this fine's transfer. Set on loaded fines
   * by the service before responding; not stored, because reports define it.
   */
  public reported = false;

  @ManyToOne(() => FineHandoutEvent, { nullable: false })
  @JoinColumn()
  public fineHandoutEvent: FineHandoutEvent;

  @ManyToOne(() => UserFineGroup, { nullable: false })
  @JoinColumn()
  public userFineGroup: UserFineGroup;

  @OneToOne(() => Transfer, { nullable: true })
  @JoinColumn()
  public transfer: Transfer | null;

  @Column({
    type: 'integer',
    transformer: DineroTransformer.Instance,
  })
  public amount: Dinero;

  /**
   * The user's balance on the handout's reference date, which determined this fine.
   * `null` for older fines whose balance could not be recovered.
   */
  @Column({
    type: 'integer',
    nullable: true,
    transformer: NullableDineroTransformer.Instance,
  })
  public referenceBalance: Dinero | null;
}
