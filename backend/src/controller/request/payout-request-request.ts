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
 * @module payout-requests
 */

import { DineroObject } from '../response/dinero-object';

/**
 * @typedef {object} PayoutRequestRequest
 * @property {string} bankAccountNumber.required - The IBAN of the bank account to transfer the money to
 * @property {string} bankAccountName.required - The name of the owner of the bank account
 * @property {integer} forId.required - The ID of the user who requested the payout
 * @property {boolean} closeAccount - Whether approving the request also closes the account. Only for your own account, and only while you have not accepted the current terms of service.
 */
export default interface PayoutRequestRequest {
  bankAccountNumber: string;
  bankAccountName: string;
  forId: number;
  closeAccount?: boolean;
}

/**
 * @typedef {object} ApprovePayoutRequestRequest
 * @property {DineroObject} amount.required - The amount of the payout request that the approver saw. The approval is refused when the balance is different by now.
 */
export interface ApprovePayoutRequestRequest {
  amount: DineroObject;
}
