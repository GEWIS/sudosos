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
 * @module service-messages
 */

import BaseResponse from './base-response';
import { ServiceMessageLevel } from '../../entity/service-message';
import { PaginationResult } from '../../helpers/pagination';

/**
 * API Response for the `service message` entity. Optional Dutch and timeframe
 * fields are absent when they are not set.
 * @typedef {allOf|BaseResponse} ServiceMessageResponse
 * @property {string} level.required - enum:information,warning,danger - Severity of the message
 * @property {string} titleEn.required - Title in English
 * @property {string} textEn.required - Body in English
 * @property {string} titleNl - Title in Dutch, absent when not set
 * @property {string} textNl - Body in Dutch, absent when not set
 * @property {string} showUntil.required - Moment after which the message is no longer shown
 * @property {boolean} maintenance.required - Whether the message concerns maintenance
 * @property {string} timeframeStart - Start of the display timeframe, absent when not set
 * @property {string} timeframeEnd - End of the display timeframe, absent when not set
 */
export interface ServiceMessageResponse extends BaseResponse {
  level: ServiceMessageLevel;
  titleEn: string;
  textEn: string;
  titleNl?: string;
  textNl?: string;
  showUntil: string;
  maintenance: boolean;
  timeframeStart?: string;
  timeframeEnd?: string;
}

/**
 * Public API Response for an active `service message`. It omits timestamps,
 * version and `showUntil` because anyone can read this without authentication.
 * Messages must never contain personal data.
 * @typedef {object} PublicServiceMessageResponse
 * @property {integer} id.required - The unique id of the message
 * @property {string} level.required - enum:information,warning,danger - Severity of the message
 * @property {string} titleEn.required - Title in English
 * @property {string} textEn.required - Body in English
 * @property {string} titleNl - Title in Dutch, absent when not set
 * @property {string} textNl - Body in Dutch, absent when not set
 * @property {string} timeframeStart - Start of the display timeframe, absent when not set
 * @property {string} timeframeEnd - End of the display timeframe, absent when not set
 * @property {boolean} maintenance.required - Whether the message concerns maintenance
 */
export interface PublicServiceMessageResponse {
  id: number;
  level: ServiceMessageLevel;
  titleEn: string;
  textEn: string;
  titleNl?: string;
  textNl?: string;
  timeframeStart?: string;
  timeframeEnd?: string;
  maintenance: boolean;
}

/**
 * Paginated API Response for the `service message` entity.
 * @typedef {object} PaginatedServiceMessageResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<ServiceMessageResponse>} records.required - Returned service messages
 */
export interface PaginatedServiceMessageResponse {
  _pagination: PaginationResult;
  records: ServiceMessageResponse[];
}
