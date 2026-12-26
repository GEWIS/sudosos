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

import { ServiceMessageLevel } from '../../entity/service-message';

/**
 * API Request for creating or replacing a `service message` entity. PUT replaces
 * all editable fields, so omitted optional fields clear their stored value.
 * @typedef {object} ServiceMessageRequest
 * @property {string} level.required - enum:information,warning,danger - Severity of the message
 * @property {string} titleEn.required - Title in English, not blank and at most 120 characters after trimming
 * @property {string} textEn.required - Body in English, not blank and at most 2000 characters after trimming
 * @property {string} titleNl - Title in Dutch, at most 120 characters after trimming; omitted, null or blank clears it - json:{"nullable":true}
 * @property {string} textNl - Body in Dutch, at most 2000 characters after trimming; omitted, null or blank clears it - json:{"nullable":true}
 * @property {string} showUntil.required - ISO 8601 moment after which the message stops being shown; must be strictly in the future
 * @property {boolean} maintenance - Whether the message concerns maintenance; defaults to false
 * @property {string} timeframeStart - ISO 8601 start of the display timeframe; both timeframe fields must be given together - json:{"nullable":true}
 * @property {string} timeframeEnd - ISO 8601 end of the display timeframe, strictly after timeframeStart; both timeframe fields must be given together - json:{"nullable":true}
 */
export default interface ServiceMessageRequest {
  level: ServiceMessageLevel;
  titleEn: string;
  textEn: string;
  titleNl?: string | null;
  textNl?: string | null;
  showUntil: string;
  maintenance?: boolean;
  timeframeStart?: string | null;
  timeframeEnd?: string | null;
}
