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
 * This is the module page of the invalid-payment-request-beneficiary-error.
 *
 * @module internal/errors
 */

/**
 * Thrown when a PaymentRequest cannot be created or paid because the
 * beneficiary user is ineligible (soft-deleted, point-of-sale, etc.).
 */
export class InvalidPaymentRequestBeneficiaryError extends Error {
  public constructor(reason: string) {
    super(`Invalid PaymentRequest beneficiary: ${reason}`);
    this.name = 'InvalidPaymentRequestBeneficiaryError';
  }
}
