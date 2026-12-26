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

import { ConflictError } from './conflict-error';

/**
 * Thrown when a user who already has a payout request waiting for a decision would get another one,
 * would become active, or would accept the terms of service although the request closes the account.
 */
export class OpenPayoutRequestError extends ConflictError {
  public constructor(userId: number) {
    super(`User ${userId} already has an open payout request.`);
    this.name = 'OpenPayoutRequestError';
  }
}
