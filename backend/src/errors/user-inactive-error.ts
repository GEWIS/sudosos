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
 * Thrown when a payment to an account may not start, because the account is inactive and the
 * payment does not pay off its exact debt, or because a payout request is waiting
 * ({@link PayoutBlocksPaymentError}). The message reaches anyone who has the payment link, so it
 * does not say which of the two it is.
 */
export class UserInactiveError extends ConflictError {
  public constructor() {
    super('This account can only pay off its exact debt, while no other payment is open and no payout is requested.');
    this.name = 'UserInactiveError';
  }
}

/**
 * Thrown when a payment to an account may not start because a payout request of it is waiting. It
 * keeps the message of {@link UserInactiveError}, so payment links do not reveal the request. Only
 * tell the owner of the account.
 */
export class PayoutBlocksPaymentError extends UserInactiveError {
  public constructor() {
    super();
    this.name = 'PayoutBlocksPaymentError';
  }
}
