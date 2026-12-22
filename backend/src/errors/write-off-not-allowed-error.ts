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
 * This is the module page of the write-off-not-allowed-error.
 *
 * @module internal/errors
 */

export type WriteOffNotAllowedCode = 'CANNOT_WRITE_OFF_SELF' | 'INVALID_USER_TYPE';

/**
 * Thrown when an account can never be written off by this caller, whatever its balance.
 * Carries the machine-readable code the controller answers with.
 */
export class WriteOffNotAllowedError extends Error {
  constructor(public readonly code: WriteOffNotAllowedCode, message: string) {
    super(message);
    this.name = 'WriteOffNotAllowedError';
  }
}
