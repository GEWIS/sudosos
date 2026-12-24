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

/**
 * Thrown when an account cannot be deleted, or get a payout request, because a Stripe deposit or
 * payment link to it may still be paid. Approving a payout request that closes the account deletes it too.
 */
export class OpenDepositsError extends Error {
  public readonly paymentIntentIds: number[];

  constructor(paymentIntentIds: number[]) {
    super(`Stripe payments ${paymentIntentIds.join(', ')} to this account may still be paid.`);
    this.name = 'OpenDepositsError';
    this.paymentIntentIds = paymentIntentIds;
  }
}
