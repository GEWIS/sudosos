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
 * @module internal/server-status
 */

/**
 * @typedef {object} ServerStatusResponse
 * @property {boolean} maintenanceMode.required - Whether the server is in maintenance mode
 */
export interface ServerStatusResponse {
  maintenanceMode: boolean;
}

/**
 * @typedef {object} ServiceMessageResponse
 * @property {string} message.required - Warning to show to all users. Empty when there is nothing to show
 */
export interface ServiceMessageResponse {
  message: string;
}

/**
 * @typedef {object} ReadinessResponse
 * @property {boolean} ready.required - Whether the server can handle requests
 * @property {string} database.required - enum:up,down - Whether the database answers queries
 * @property {string} redis.required - enum:up,down,disabled - Whether Redis answers commands. `disabled` when the server runs without Redis (outside production).
 */
export interface ReadinessResponse {
  ready: boolean;
  database: 'up' | 'down';
  redis: 'up' | 'down' | 'disabled';
}
