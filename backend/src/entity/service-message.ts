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
 * `ServiceMessage` stores an admin-authored notice shown to users until it expires.
 * A message is active while `showUntil` is strictly in the future (`showUntil > now`); once
 * `showUntil` is reached, `GET /public/service-messages` omits it.
 *
 * Messages are public data: `GET /public/service-messages` answers without authentication,
 * so messages must never contain personal data. Dutch fields (`titleNl`, `textNl`) and
 * display timeframes (`timeframeStart`, `timeframeEnd`) are optional; clients handle Dutch
 * fallback, and timeframes never filter or delay visibility.
 *
 * All `ServiceMessage` routes mark `availableDuringMaintenance: true`, so permitted callers
 * can read and manage notices while maintenance mode is on without `overrideMaintenance`. The
 * `maintenance` boolean is a display label only and never reads or toggles `maintenanceMode`.
 *
 * For API interactions, refer to the [Swagger Documentation](https://sudosos.gewis.nl/api/api-docs/#/serviceMessages).
 *
 * @module service-messages
 * @mergeTarget
 */

import { Column, Entity, Index } from 'typeorm';
import BaseEntity from './base-entity';

export enum ServiceMessageLevel {
  Information = 'information',
  Warning = 'warning',
  Danger = 'danger',
}

/**
 * TypeORM entity for the `service_message` table.
 * @typedef {BaseEntity} ServiceMessage
 * @property {string} level - Severity of the message
 * @property {string} titleEn - Title in English
 * @property {string} textEn - Body in English
 * @property {string} titleNl - Title in Dutch
 * @property {string} textNl - Body in Dutch
 * @property {string} showUntil - Moment after which the message is no longer shown
 * @property {boolean} maintenance - Whether the message concerns maintenance
 * @property {string} timeframeStart - Optional start of the display timeframe
 * @property {string} timeframeEnd - Optional end of the display timeframe
 */
@Entity()
export default class ServiceMessage extends BaseEntity {
  @Column({ type: 'varchar', length: 16 })
  public level: ServiceMessageLevel;

  @Column({ type: 'varchar', length: 120 })
  public titleEn: string;

  @Column({ type: 'varchar', length: 2000 })
  public textEn: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  public titleNl: string | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  public textNl: string | null;

  @Index()
  @Column({ type: 'datetime' })
  public showUntil: Date;

  @Column({ type: 'boolean', default: false })
  public maintenance: boolean;

  @Column({ type: 'datetime', nullable: true })
  public timeframeStart: Date | null;

  @Column({ type: 'datetime', nullable: true })
  public timeframeEnd: Date | null;
}
