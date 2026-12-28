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
 * @module internal/errors
 */

export type ApiKeyErrorCode =
  | 'API_KEY_NOT_FOUND'
  | 'INVALID_API_KEY_NAME'
  | 'DUPLICATE_API_KEY_NAME'
  | 'INVALID_EXPIRY'
  | 'SCOPE_NOT_ALLOWED'
  | 'SCOPE_ESCALATION'
  | 'API_KEY_CHANGED'
  | 'API_KEY_EXPIRED';

/**
 * A refused change of an API key. Carries the machine-readable code the controller answers with.
 */
export class ApiKeyError extends Error {
  public constructor(public readonly code: ApiKeyErrorCode, message: string) {
    super(message);
    this.name = 'ApiKeyError';
  }
}
