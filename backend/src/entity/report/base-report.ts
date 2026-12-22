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
 * This is the module page of base-report.
 *
 * @module reports
 */

import { Column, JoinColumn, ManyToOne } from 'typeorm';
import { Dinero } from 'dinero.js';
import BaseEntity from '../base-entity';
import type User from '../user/user';
import DineroTransformer from '../transformer/dinero-transformer';

/**
 * Shared fields of a stored report. A stored report is immutable once created: it records
 * the period, the treasurer's reference, who created it, and the VAT totals fixed at
 * creation time. Not an entity itself; concrete reports such as
 * {@link FineReport} declare the `@Entity()` table.
 *
 * @typedef {BaseEntity} BaseReport
 * @property {Date} fromDate.required - Inclusive start of the reported period.
 * @property {Date} toDate.required - Exclusive end of the reported period.
 * @property {string} reference.required - Free-text reference supplied by the treasurer.
 * @property {User.model} createdBy.required - User who created the stored report.
 * @property {Dinero.model} totalInclVat.required - Reported total including VAT.
 * @property {Dinero.model} totalExclVat.required - Reported total excluding VAT.
 * @property {Dinero.model} vatAmount.required - VAT amount of the reported total.
 * @property {number} vatPercentage.required - VAT percentage used to split the total.
 */
export default class BaseReport extends BaseEntity {
  @Column({ type: 'datetime', precision: 6 })
  public fromDate: Date;

  @Column({ type: 'datetime', precision: 6 })
  public toDate: Date;

  @Column()
  public reference: string;

  @ManyToOne('User', { nullable: false })
  @JoinColumn()
  public createdBy: User;

  @Column({ type: 'integer', transformer: DineroTransformer.Instance })
  public totalInclVat: Dinero;

  @Column({ type: 'integer', transformer: DineroTransformer.Instance })
  public totalExclVat: Dinero;

  @Column({ type: 'integer', transformer: DineroTransformer.Instance })
  public vatAmount: Dinero;

  @Column({ type: 'double' })
  public vatPercentage: number;
}
